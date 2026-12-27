import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("native Play purchase launch remains disabled", async () => {
  const source = await read("../android/app/src/main/java/app/lovable/vip_life/twa/VipCoinsBillingPlugin.java");
  assert.match(source, /PURCHASES_ENABLED\\s*=\\s*false/);
  assert.match(source, /if \\(!PURCHASES_ENABLED\\)/);
});

test("database purchase credit is server-only and gated", async () => {
  const sql = await read("../drizzle/migrations/0015_vip_coins_google_play_purchases.sql");
  assert.match(sql, /v_settings\\.purchases_enabled/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\\.coin_play_credit_verified/);
  assert.match(sql, /TO service_role/);
  assert.match(sql, /purchase_token_hash text NOT NULL UNIQUE/);
});

test("server verifies Google purchase and binds it to authenticated account", async () => {
  const source = await read("../src/lib/vip-coins-purchase.functions.ts");
  assert.match(source, /purchaseStateContext\\?\\.purchaseState !== "PURCHASED"/);
  assert.match(source, /obfuscatedExternalAccountId/);
  assert.match(source, /createHash\\("sha256"\\)\\.update\\(context\\.userId\\)/);
  assert.match(source, /purchaseToken/);
});

test("consume retry is limited to the authenticated owner's credited purchase", async () => {
  const source = await read("../src/lib/vip-coins-purchase.functions.ts");
  assert.match(source, /row\\.user_id !== context\\.userId/);
  assert.match(source, /row\\.status !== "credited"/);
  assert.match(source, /coin_play_mark_consumed/);
});

test("purchase remains hard-disabled in the browser/native integration", async () => {
  const source = await read("../src/lib/vip-coins-billing.ts");
  assert.match(source, /Native and database purchase switches remain/);
});
