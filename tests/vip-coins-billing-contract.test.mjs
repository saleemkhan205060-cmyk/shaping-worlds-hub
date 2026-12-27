import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("native Play purchase launch remains disabled", async () => {
  const source = await read("../android/app/src/main/java/app/lovable/vip_life/twa/VipCoinsBillingPlugin.java");
  assert.ok(source.includes("PURCHASES_ENABLED = false"));
  assert.ok(source.includes("if (!PURCHASES_ENABLED)"));
});

test("database purchase credit is server-only and gated", async () => {
  const sql = await read("../drizzle/migrations/0015_vip_coins_google_play_purchases.sql");
  assert.ok(sql.includes("v_settings.purchases_enabled"));
  assert.ok(sql.includes("REVOKE ALL ON FUNCTION public.coin_play_credit_verified"));
  assert.ok(sql.includes("TO service_role"));
  assert.ok(sql.includes("purchase_token_hash text NOT NULL UNIQUE"));
});

test("server verifies Google purchase and binds it to authenticated account", async () => {
  const source = await read("../src/lib/vip-coins-purchase.functions.ts");
  assert.ok(source.includes('purchaseStateContext?.purchaseState !== "PURCHASED"'));
  assert.ok(source.includes("obfuscatedExternalAccountId"));
  assert.ok(source.includes('createHash("sha256").update(context.userId)'));
  assert.ok(source.includes("purchaseToken"));
});

test("consume retry is limited to the authenticated owner's credited purchase", async () => {
  const source = await read("../src/lib/vip-coins-purchase.functions.ts");
  assert.ok(source.includes("row.user_id !== context.userId"));
  assert.ok(source.includes('row.status !== "credited"'));
  assert.ok(source.includes("coin_play_mark_consumed"));
});

test("purchase remains hard-disabled in the browser/native integration", async () => {
  const source = await read("../src/lib/vip-coins-billing.ts");
  assert.ok(source.includes("Native and database purchase switches remain"));
});
