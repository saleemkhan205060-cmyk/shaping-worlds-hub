import { createHash, createPublicKey, createVerify } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

// Runs on the app's own server. Database access is the project's built-in
// server client; no database address or key is passed in or configured here.
type Env = {
  GOOGLE_PLAY_PACKAGE_NAME: string;
  GOOGLE_PUBSUB_OIDC_AUDIENCE: string;
  GOOGLE_PUBSUB_SERVICE_ACCOUNT_EMAIL: string;
};

export type GooglePlayRtdnDeps = { env?: Env; db?: SupabaseClient };

/** Settings are read per request; a missing one means the endpoint refuses everything. */
function readEnv(): Env | null {
  const packageName = process.env.GOOGLE_PLAY_PACKAGE_NAME;
  const audience = process.env.GOOGLE_PUBSUB_OIDC_AUDIENCE;
  const email = process.env.GOOGLE_PUBSUB_SERVICE_ACCOUNT_EMAIL;
  if (!packageName || !audience || !email) return null;
  return {
    GOOGLE_PLAY_PACKAGE_NAME: packageName,
    GOOGLE_PUBSUB_OIDC_AUDIENCE: audience,
    GOOGLE_PUBSUB_SERVICE_ACCOUNT_EMAIL: email,
  };
}

type PubSubEnvelope = {
  message?: { messageId?: string; publishTime?: string; data?: string };
  subscription?: string;
};
type RtdnPayload = {
  version?: string;
  packageName?: string;
  eventTimeMillis?: string;
  oneTimeProductNotification?: {
    notificationType?: number;
    purchaseToken?: string;
    sku?: string;
  };
  voidedPurchaseNotification?: {
    purchaseToken?: string;
    productId?: string;
    refundType?: number;
  };
};

function decodePart(value: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Record<string, unknown>;
}

async function verifyPubSubOidc(token: string, env: Env): Promise<void> {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Invalid bearer token");
  const header = decodePart(parts[0]);
  const claims = decodePart(parts[1]);
  if (header.alg !== "RS256" || typeof header.kid !== "string") throw new Error("Unsupported OIDC token");
  const issuer = claims.iss;
  if (issuer !== "https://accounts.google.com" && issuer !== "accounts.google.com") {
    throw new Error("Invalid OIDC issuer");
  }
  if (claims.aud !== env.GOOGLE_PUBSUB_OIDC_AUDIENCE ||
      claims.email !== env.GOOGLE_PUBSUB_SERVICE_ACCOUNT_EMAIL ||
      claims.email_verified !== true ||
      typeof claims.exp !== "number" || claims.exp <= Math.floor(Date.now() / 1000) ||
      typeof claims.iat !== "number" || claims.iat > Math.floor(Date.now() / 1000) + 60 ||
      claims.iat < Math.floor(Date.now() / 1000) - 3600) {
    throw new Error("OIDC claims did not match configured Pub/Sub identity");
  }
  const jwksResponse = await fetch("https://www.googleapis.com/oauth2/v3/certs");
  if (!jwksResponse.ok) throw new Error("Google signing keys unavailable");
  const jwks = await jwksResponse.json() as { keys?: Array<Record<string, unknown>> };
  const jwk = jwks.keys?.find((key) => key.kid === header.kid && key.kty === "RSA");
  if (!jwk) throw new Error("Unknown Google signing key");
  const publicKey = createPublicKey({ key: jwk, format: "jwk" });
  const verifier = createVerify("RSA-SHA256");
  verifier.update(parts[0] + "." + parts[1]);
  verifier.end();
  if (!verifier.verify(publicKey, Buffer.from(parts[2], "base64url"))) {
    throw new Error("Invalid Pub/Sub OIDC signature");
  }
}

async function loadServerDb(): Promise<SupabaseClient> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as SupabaseClient;
}

export async function handleGooglePlayRtdn(request: Request, deps: GooglePlayRtdnDeps = {}): Promise<Response> {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const env = deps.env ?? readEnv();
  if (!env) return new Response("Not configured", { status: 503 });
  const auth = request.headers.get("authorization") ?? "";
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (!match) return new Response("Unauthorized", { status: 401 });
  try {
    await verifyPubSubOidc(match[1], env);
    if (env.GOOGLE_PLAY_PACKAGE_NAME !== "app.lovable.vip_life.twa") {
      throw new Error("Google Play package mismatch");
    }
    const envelope = await request.json() as PubSubEnvelope;
    const message = envelope.message;
    if (!message?.messageId || !message.data) return new Response("Invalid Pub/Sub envelope", { status: 400 });
    const payload = JSON.parse(Buffer.from(message.data, "base64").toString("utf8")) as RtdnPayload;
    if (payload.packageName !== env.GOOGLE_PLAY_PACKAGE_NAME) return new Response("Package mismatch", { status: 400 });

    const oneTime = payload.oneTimeProductNotification;
    const voided = payload.voidedPurchaseNotification;
    if (!oneTime && !voided) return new Response(null, { status: 204 });
    const token = oneTime?.purchaseToken ?? voided?.purchaseToken;
    const productId = oneTime?.sku ?? voided?.productId ?? null;
    if (!token || !productId) return new Response("Notification missing purchase reference", { status: 400 });
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const db = deps.db ?? await loadServerDb();
    const requiresReview = Boolean(voided) || oneTime?.notificationType === 2;
    // A canceled one-time product notification is normalized into the same
    // manual void-review queue; Google Play Voided Purchases remains the source of truth.
    const kind = requiresReview ? "voided_purchase" : "one_time_product";
    const { error: insertError } = await db.from("coin_play_rtdn_events").insert({
      pubsub_message_id: message.messageId,
      notification_kind: kind,
      notification_type: voided?.refundType ?? null,
      purchase_token_hash: tokenHash,
      product_id: productId,
      event_time_millis: payload.eventTimeMillis ? Number(payload.eventTimeMillis) : null,
      processing_state: requiresReview ? "review_required" : "received",
    });
    if (insertError && !/duplicate|unique/i.test(insertError.message)) {
      throw new Error("Could not persist RTDN event");
    }
    if (requiresReview) {
      const { error } = await db.from("coin_play_purchases")
        .update({ refund_review_state: "manual_review", updated_at: new Date().toISOString() })
        .eq("purchase_token_hash", tokenHash).eq("product_id", productId);
      if (error) throw new Error("Could not flag purchase for refund review");
    }
    return new Response(null, { status: 204 });
  } catch {
    // Do not return secrets, raw notification payloads, or purchase tokens.
    return new Response("Invalid notification", { status: 401 });
  }
}
