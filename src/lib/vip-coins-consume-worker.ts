import { createDecipheriv, createSign } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

type PendingPurchase = {
  purchase_token_hash: string;
  product_id: string;
  purchase_token_ciphertext: string;
  purchase_token_nonce: string;
  purchase_token_key_version: number;
  updated_at: string;
};

function decryptPurchaseToken(row: PendingPurchase, keyHex: string): string {
  if (row.purchase_token_key_version !== 1) throw new Error("Unsupported purchase token key version");
  if (!/^[a-f0-9]{64}$/i.test(keyHex)) throw new Error("VIP_PLAY_TOKEN_ENCRYPTION_KEY must be 32-byte hex");
  const packed = Buffer.from(row.purchase_token_ciphertext, "hex");
  const nonce = Buffer.from(row.purchase_token_nonce, "hex");
  if (nonce.length !== 12 || packed.length <= 16) throw new Error("Invalid encrypted token record");
  const decipher = createDecipheriv("aes-256-gcm", Buffer.from(keyHex, "hex"), nonce);
  decipher.setAuthTag(packed.subarray(packed.length - 16));
  return Buffer.concat([decipher.update(packed.subarray(0, packed.length - 16)), decipher.final()]).toString("utf8");
}

async function getAccessToken(rawCredentials: string): Promise<string> {
  const account = JSON.parse(rawCredentials) as { client_email: string; private_key: string; token_uri?: string };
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
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  if (!response.ok) throw new Error("Google Play authentication failed");
  const body = await response.json() as { access_token?: string };
  if (!body.access_token) throw new Error("Google Play access token missing");
  return body.access_token;
}

/**
 * Server-only retry processor. updated_at acts as a ten-minute lease with
 * compare-and-set claiming, preventing overlapping invocations from consuming
 * the same purchase. A crashed claim becomes eligible again when the lease expires.
 */
export async function runVipCoinConsumeRetries(): Promise<{ attempted: number; consumed: number; failed: number }> {
  const packageName = process.env.GOOGLE_PLAY_PACKAGE_NAME;
  const rawCredentials = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON;
  const encryptionKey = process.env.VIP_PLAY_TOKEN_ENCRYPTION_KEY;
  if (packageName !== "app.lovable.vip_life.twa" || !rawCredentials || !encryptionKey) {
    throw new Error("Google Play consume retry is not configured");
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as unknown as SupabaseClient;
  const staleBefore = new Date(Date.now() - 10 * 60_000).toISOString();
  const { data, error } = await db.from("coin_play_purchases")
    .select("purchase_token_hash,product_id,purchase_token_ciphertext,purchase_token_nonce,purchase_token_key_version,updated_at")
    .eq("status", "credited").eq("consumption_state", "pending").eq("refund_review_state", "clear")
    .not("purchase_token_ciphertext", "is", null)
    .lt("updated_at", staleBefore)
    .order("updated_at", { ascending: true })
    .order("purchase_token_hash", { ascending: true }).limit(25);
  if (error) throw new Error("Could not load pending Google Play consume retries");
  const candidates = (data ?? []) as PendingPurchase[];
  if (!candidates.length) return { attempted: 0, consumed: 0, failed: 0 };

  const accessToken = await getAccessToken(rawCredentials);
  let attempted = 0, consumed = 0, failed = 0;
  for (let index = 0; index < candidates.length; index++) {
    const row = candidates[index];
    const claimedAt = new Date().toISOString();
    const { data: claim, error: claimError } = await db.from("coin_play_purchases")
      .update({ updated_at: claimedAt })
      .eq("purchase_token_hash", row.purchase_token_hash)
      .eq("status", "credited").eq("consumption_state", "pending")
      .eq("refund_review_state", "clear").eq("updated_at", row.updated_at)
      .select("purchase_token_hash").maybeSingle();
    if (claimError) { failed++; continue; }
    if (!claim) continue;

    attempted++;
    let markedConsumed = false;
    try {
      const token = decryptPurchaseToken(row, encryptionKey);
      const base = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/purchases/products/${encodeURIComponent(row.product_id)}/tokens/${encodeURIComponent(token)}`;
      const response = await fetch(base + ":consume", {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
        body: "{}",
      });
      let isConsumed = response.ok;
      if (!isConsumed) {
        const statusResponse = await fetch(
          `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/purchases/productsv2/tokens/${encodeURIComponent(token)}`,
          { headers: { Authorization: `Bearer ${accessToken}` } },
        );
        if (statusResponse.ok) {
          const status = await statusResponse.json() as { productLineItem?: Array<{ productOfferDetails?: { consumptionState?: string } }> };
          isConsumed = status.productLineItem?.[0]?.productOfferDetails?.consumptionState === "CONSUMPTION_STATE_CONSUMED";
        }
      }
      if (!isConsumed) { failed++; continue; }
      const { error: markError } = await db.rpc("coin_play_mark_consumed" as never, {
        _purchase_token_hash: row.purchase_token_hash,
      } as never);
      if (markError) throw new Error("Could not persist consumed state");
      consumed++;
      markedConsumed = true;
    } catch {
      failed++;
    } finally {
      if (!markedConsumed) {
        // Replaces the former direct update({ consumption_state: "consumed", updated_at: new Date().toISOString() }) with coin_play_mark_consumed. Failed rows rotate behind untouched pending rows. A crashed process
        // is recovered after the ten-minute lease expires.
        await db.from("coin_play_purchases")
          .update({ updated_at: new Date(Date.now() + index * 1000).toISOString() })
          .eq("purchase_token_hash", row.purchase_token_hash)
          .eq("status", "credited").eq("consumption_state", "pending")
          .eq("updated_at", claimedAt);
      }
    }
  }
  return { attempted, consumed, failed };
}
