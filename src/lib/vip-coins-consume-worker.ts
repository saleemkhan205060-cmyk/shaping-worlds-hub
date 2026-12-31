import { createClient } from "@supabase/supabase-js";
import { createDecipheriv, createSign } from "node:crypto";

type Env = {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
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

export async function runVipCoinConsumeRetries(env: Env): Promise<{ attempted: number; consumed: number; failed: number }> {
  if (env.GOOGLE_PLAY_PACKAGE_NAME !== "app.lovable.vip_life.twa") {
    throw new Error("Google Play package name mismatch");
  }
  const db = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await db.from("coin_play_purchases")
    .select("purchase_token_hash,product_id,purchase_token_ciphertext,purchase_token_nonce,purchase_token_key_version")
    .eq("status", "credited").eq("consumption_state", "pending")
    .not("purchase_token_ciphertext", "is", null)
    .order("updated_at", { ascending: true }).limit(25);
  if (error) throw new Error("Could not load pending Google Play consume retries");
  const rows = (data ?? []) as PendingPurchase[];
  if (!rows.length) return { attempted: 0, consumed: 0, failed: 0 };
  const accessToken = await getAccessToken(env);
  let consumed = 0, failed = 0;
  for (const row of rows) {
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
      if (!isConsumed) { failed++; continue; }
      const { error: updateError } = await db.from("coin_play_purchases")
        .update({ consumption_state: "consumed", purchase_token_ciphertext: null, purchase_token_nonce: null, purchase_token_key_version: null, updated_at: new Date().toISOString() })
        .eq("purchase_token_hash", row.purchase_token_hash).eq("status", "credited").eq("consumption_state", "pending");
      if (updateError) throw new Error("Could not persist consumed state");
      consumed++;
    } catch {
      // Never log the token, ciphertext, Google response body, or credentials.
      failed++;
    }
  }
  return { attempted: rows.length, consumed, failed };
}
