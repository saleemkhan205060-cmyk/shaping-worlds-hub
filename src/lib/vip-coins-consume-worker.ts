import type { SupabaseClient } from "@supabase/supabase-js";
import { createDecipheriv, createHash, createSign, timingSafeEqual } from "node:crypto";

// Runs on the app's own server. Database access is the project's built-in
// server client; no database address or key is passed in or configured here.
type Env = {
  GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: string;
  GOOGLE_PLAY_PACKAGE_NAME: string;
  VIP_PLAY_TOKEN_ENCRYPTION_KEY: string;
};

type PendingPurchase = {
  purchase_token_hash: string;
  product_id: string;
  purchase_token_ciphertext: string;
  purchase_token_nonce: string;
  purchase_token_key_version: number;
};

function decryptPurchaseToken(row: PendingPurchase, env: Env): string {
  if (row.purchase_token_key_version !== 1) throw new Error("Unsupported purchase token key version");
  if (!/^[a-f0-9]{64}$/i.test(env.VIP_PLAY_TOKEN_ENCRYPTION_KEY)) {
    throw new Error("VIP_PLAY_TOKEN_ENCRYPTION_KEY must be 32-byte hex");
  }
  const key = Buffer.from(env.VIP_PLAY_TOKEN_ENCRYPTION_KEY, "hex");
  const nonce = Buffer.from(row.purchase_token_nonce, "hex");
  const packed = Buffer.from(row.purchase_token_ciphertext, "hex");
  if (nonce.length !== 12 || packed.length <= 16) throw new Error("Invalid encrypted token record");
  const ciphertext = packed.subarray(0, packed.length - 16);
  const tag = packed.subarray(packed.length - 16);
  const decipher = createDecipheriv("aes-256-gcm", key, nonce);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

async function getAccessToken(env: Env): Promise<string> {
  const account = JSON.parse(env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON) as {
    client_email: string; private_key: string; token_uri?: string;
  };
  if (!account.client_email || !account.private_key) throw new Error("Invalid Google Play service account");
  const tokenUri = account.token_uri || "https://oauth2.googleapis.com/token";
  const now = Math.floor(Date.now() / 1000);
  const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const unsigned = enc({ alg: "RS256", typ: "JWT" }) + "." + enc({
    iss: account.client_email, scope: "https://www.googleapis.com/auth/androidpublisher",
    aud: tokenUri, iat: now, exp: now + 3600,
  });
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned); signer.end();
  const assertion = unsigned + "." + signer.sign(account.private_key).toString("base64url");
  const response = await fetch(tokenUri, {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion,
    }),
  });
  if (!response.ok) throw new Error("Google Play authentication failed");
  const body = await response.json() as { access_token?: string };
  if (!body.access_token) throw new Error("Google Play access token missing");
  return body.access_token;
}

export type ConsumeRetryDeps = { env?: Env; db?: SupabaseClient; now?: () => number };
export type ConsumeRetryResult = {
  attempted: number; consumed: number; failed: number; skipped: number; remaining: number;
};

// One run handles a small fixed batch; each purchase needs up to two Google calls.
const BATCH_SIZE = 10;
// A claimed purchase is invisible to other runs for this long, so a run that is
// cut short never leaves it stuck and two runs never work on the same purchase.
const CLAIM_LEASE_MS = 10 * 60_000;

function readEnv(): Env {
  const account = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON;
  const packageName = process.env.GOOGLE_PLAY_PACKAGE_NAME;
  const key = process.env.VIP_PLAY_TOKEN_ENCRYPTION_KEY;
  if (!account || !packageName || !key) throw new Error("Google Play consume retry is not configured");
  return {
    GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: account,
    GOOGLE_PLAY_PACKAGE_NAME: packageName,
    VIP_PLAY_TOKEN_ENCRYPTION_KEY: key,
  };
}

async function loadServerDb(): Promise<SupabaseClient> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as SupabaseClient;
}

/**
 * The retry address is reachable from outside, so every call must carry the
 * server's own scheduling credential. Compared in constant time; a missing
 * credential on either side refuses the call.
 */
export function isAuthorizedScheduleCall(authorization: string | null, expected: string | undefined): boolean {
  if (!expected) return false;
  const presented = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!presented) return false;
  const a = createHash("sha256").update(presented).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export async function runVipCoinConsumeRetries(deps: ConsumeRetryDeps = {}): Promise<ConsumeRetryResult> {
  const now = deps.now ?? Date.now;
  const db = deps.db ?? await loadServerDb();
  const startedAt = new Date(now()).toISOString();
  const { data, error } = await db.from("coin_play_purchases")
    .select("purchase_token_hash,product_id,purchase_token_ciphertext,purchase_token_nonce,purchase_token_key_version")
    .eq("status", "credited").eq("consumption_state", "pending").eq("refund_review_state", "clear")
    .not("purchase_token_ciphertext", "is", null)
    .lte("updated_at", startedAt)
    .order("updated_at", { ascending: true })
    .order("purchase_token_hash", { ascending: true }).limit(BATCH_SIZE);
  if (error) throw new Error("Could not load pending Google Play consume retries");
  const rows = (data ?? []) as PendingPurchase[];
  if (!rows.length) {
    return { attempted: 0, consumed: 0, failed: 0, skipped: 0, remaining: await countWaiting(db) };
  }
  // Google settings are only needed once there is work to do.
  const env = deps.env ?? readEnv();
  if (env.GOOGLE_PLAY_PACKAGE_NAME !== "app.lovable.vip_life.twa") {
    throw new Error("Google Play package name mismatch");
  }
  const accessToken = await getAccessToken(env);
  let consumed = 0, failed = 0, skipped = 0;
  for (const [index, row] of rows.entries()) {
    // Claim the purchase just before working on it. Another run that already
    // claimed it has moved its time forward, so this update matches nothing.
    const { data: claimed, error: claimError } = await db.from("coin_play_purchases")
      .update({ updated_at: new Date(now() + CLAIM_LEASE_MS).toISOString() })
      .eq("purchase_token_hash", row.purchase_token_hash)
      .eq("status", "credited").eq("consumption_state", "pending").eq("refund_review_state", "clear")
      .lte("updated_at", startedAt)
      .select("purchase_token_hash");
    if (claimError || !claimed?.length) {
      skipped++;
      continue;
    }
    let markedConsumed = false;
    try {
      const token = decryptPurchaseToken(row, env);
      const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(env.GOOGLE_PLAY_PACKAGE_NAME)}/purchases/products/${encodeURIComponent(row.product_id)}/tokens/${encodeURIComponent(token)}:consume`;
      const response = await fetch(url, {
        method: "POST", headers: { Authorization: `Bearer ${accessToken}`, "content-type": "application/json" }, body: "{}",
      });
      let isConsumed = response.ok;
      if (!isConsumed) {
        const statusUrl = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(env.GOOGLE_PLAY_PACKAGE_NAME)}/purchases/productsv2/tokens/${encodeURIComponent(token)}`;
        const statusResponse = await fetch(statusUrl, { headers: { Authorization: `Bearer ${accessToken}` } });
        if (statusResponse.ok) {
          const status = await statusResponse.json() as { productLineItem?: Array<{ productOfferDetails?: { consumptionState?: string } }> };
          isConsumed = status.productLineItem?.[0]?.productOfferDetails?.consumptionState === "CONSUMPTION_STATE_CONSUMED";
        }
      }
      if (!isConsumed) {
        failed++;
        continue;
      }
      // The database routine is the only writer of the consumed state; it
      // leaves the encrypted token in place for later refund verification.
      const { data: marked, error: markError } = await db.rpc("coin_play_mark_consumed", {
        _purchase_token_hash: row.purchase_token_hash,
      });
      if (markError || marked !== true) throw new Error("Could not persist consumed state");
      consumed++;
      markedConsumed = true;
    } catch {
      // Never log the token, ciphertext, Google response body, or credentials.
      failed++;
    } finally {
      if (!markedConsumed) {
        // Release the claim and move failed rows behind untouched rows so a full batch cannot starve the queue.
        // The small per-row offset also gives deterministic ordering when a whole batch fails together.
        await db.from("coin_play_purchases")
          .update({ updated_at: new Date(now() + index * 1000).toISOString() })
          .eq("purchase_token_hash", row.purchase_token_hash)
          .eq("status", "credited")
          .eq("consumption_state", "pending");
      }
    }
  }
  return { attempted: rows.length, consumed, failed, skipped, remaining: await countWaiting(db) };
}

/** Purchases still waiting, so the schedule can be switched off when this reaches zero. */
async function countWaiting(db: SupabaseClient): Promise<number> {
  const { count, error } = await db.from("coin_play_purchases")
    .select("purchase_token_hash", { count: "exact", head: true })
    .eq("status", "credited").eq("consumption_state", "pending").eq("refund_review_state", "clear")
    .not("purchase_token_ciphertext", "is", null);
  if (error) throw new Error("Could not count pending Google Play consume retries");
  return count ?? 0;
}
