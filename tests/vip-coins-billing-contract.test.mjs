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
  const sql = await read("../drizzle/migrations/0023_vip_coins_google_play_purchases.sql");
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


test("purchase verifier rejects non-purchased states and mismatched product quantities", async () => {
  const source = await read("../src/lib/vip-coins-purchase.functions.ts");
  assert.ok(source.includes('purchaseStateContext?.purchaseState !== "PURCHASED"'));
  assert.ok(source.includes("purchasedLines.length !== 1"));
  assert.ok(source.includes("purchasedLines[0].productId !== data.productId"));
  assert.ok(source.includes("(purchasedLines[0].productOfferDetails?.quantity ?? 1) !== 1"));
});

test("purchase credit is idempotent and refuses cross-account token reuse", async () => {
  const sql = await read("../drizzle/migrations/0023_vip_coins_google_play_purchases.sql");
  assert.ok(sql.includes("purchase_token_hash text NOT NULL UNIQUE"));
  assert.ok(sql.includes("ON CONFLICT DO NOTHING"));
  assert.ok(sql.includes("v_purchase.user_id IS DISTINCT FROM _user_id"));
  assert.ok(sql.includes("v_purchase.product_id IS DISTINCT FROM _product_id"));
});

test("consume retry schema and database state are consistent", async () => {
  const migration = await read("../drizzle/migrations/0024_vip_coins_consume_retry.sql");
  const source = await read("../src/lib/vip-coins-purchase.functions.ts");
  assert.ok(migration.includes("consumption_state text NOT NULL DEFAULT 'pending'"));
  assert.ok(migration.includes("coin_play_mark_consumed"));
  assert.ok(source.includes('.select("user_id, product_id, status, consumption_state")'));
  assert.ok(source.includes('row.consumption_state === "consumed"'));
  assert.ok(source.includes('consumptionPending: true'));
});

test("purchase credit remains disabled at every activation gate", async () => {
  const native = await read("../android/app/src/main/java/app/lovable/vip_life/twa/VipCoinsBillingPlugin.java");
  const browser = await read("../src/lib/vip-coins-billing.ts");
  const migration = await read("../drizzle/migrations/0023_vip_coins_google_play_purchases.sql");
  assert.ok(native.includes("PURCHASES_ENABLED = false"));
  assert.ok(browser.includes("Native and database purchase switches remain"));
  assert.ok(migration.includes("NOT v_settings.purchases_enabled"));
});

test("duplicate purchase migration number has been removed", async () => {
  const { access } = await import("node:fs/promises");
  await assert.rejects(
    access(new URL("../drizzle/migrations/0015_vip_coins_play_purchase_ledger.sql", import.meta.url)),
  );
});


test("client makes one authenticated consume retry without issuing a second credit", async () => {
  const source = await read("../src/lib/vip-coins-billing.ts");
  assert.ok(source.includes("retryVipCoinPlayConsumption"));
  assert.ok(source.includes('verification.consumptionPending === true'));
  assert.ok(source.includes("purchaseToken: purchase.purchaseToken"));
});


test("restart recovery queries owned purchases and re-verifies each token on the server", async () => {
  const native = await read("../android/app/src/main/java/app/lovable/vip_life/twa/VipCoinsBillingPlugin.java");
  const client = await read("../src/lib/vip-coins-billing.ts");
  assert.ok(native.includes("queryPurchasesAsync"));
  assert.ok(native.includes("queryOwnedPurchases"));
  assert.ok(client.includes("recoverVipCoinPlayPurchases"));
  assert.ok(client.includes("VipCoinsBilling.queryOwnedPurchases()"));
  assert.ok(client.includes("verifyVipCoinPlayPurchase({"));
  assert.ok(client.includes("purchase.products.length !== 1"));
});

test("verified purchase credit preserves free and purchased wallet buckets", async () => {
  const sql = await read("../drizzle/migrations/0023_vip_coins_google_play_purchases.sql");
  assert.ok(sql.includes("SELECT balance, free_balance, purchased_balance"));
  assert.ok(sql.includes("v_new_purchased := v_purchased + v_purchase.coins_credited"));
  assert.ok(sql.includes("free_balance_after, purchased_balance_after"));
  assert.ok(sql.includes("free_balance = v_tx.free_balance_after"));
  assert.ok(sql.includes("purchased_balance = v_tx.purchased_balance_after"));
  assert.ok(sql.includes("balance = v_tx.balance_after"));
});


test("refund reversal is admin-confirmed, append-only, and never debits free coins", async () => {
  const sql = await read("../drizzle/migrations/0027_vip_coins_refund_reversal_ledger.sql");
  assert.ok(sql.includes("private.has_role(_confirmed_by, 'admin')"));
  assert.ok(sql.includes("LEAST(v_wallet.purchased_balance, v_due)"));
  assert.ok(sql.includes("free_balance_after"));
  assert.ok(sql.includes("v_wallet.free_balance"));
  assert.ok(sql.includes("coins_deficit"));
  assert.ok(sql.includes("purchase_id uuid NOT NULL UNIQUE"));
  assert.ok(sql.includes("pubsub_message_id text NOT NULL UNIQUE"));
  assert.ok(sql.includes("REVOKE ALL ON FUNCTION public.coin_play_apply_confirmed_refund"));
  assert.ok(sql.includes("TO service_role"));
});


test("consumed purchase token remains encrypted for later refund verification", async () => {
  const worker = await read("../src/lib/vip-coins-consume-worker.ts");
  // The consumed state is written only by the database routine, which leaves the token columns alone.
  assert.ok(worker.includes('db.rpc("coin_play_mark_consumed"'));
  assert.ok(!worker.includes('consumption_state: "consumed"'));
  assert.ok(!worker.includes("purchase_token_ciphertext: null"));
  assert.ok(!worker.includes("purchase_token_nonce: null"));
});

test("refund confirmation requires an admin and Google's voided-purchase API", async () => {
  const source = await read("../src/lib/vip-coins-purchase.functions.ts");
  assert.ok(source.includes("confirmVipCoinPlayRefund"));
  assert.ok(source.includes("assertCoinAdmin(context.supabase, context.userId)"));
  assert.ok(source.includes('event.processing_state !== "review_required"'));
  assert.ok(source.includes("purchases/voidedpurchases"));
  assert.ok(source.includes("item.purchaseToken === token"));
  assert.ok(source.includes("item.productId === event.product_id"));
  assert.ok(source.includes("coin_play_apply_confirmed_refund"));
});


test("refund review queue is admin-only and never exposes purchase token material", async () => {
  const source = await read("../src/lib/vip-coins-purchase.functions.ts");
  const start = source.indexOf("export const listVipCoinRefundReviews");
  assert.ok(start >= 0);
  const action = source.slice(start);
  assert.ok(action.includes("assertCoinAdmin(context.supabase, context.userId)"));
  assert.ok(action.includes('notification_kind", "voided_purchase"'));
  assert.ok(action.includes('processing_state", "review_required"'));
  assert.ok(action.includes("purchase_token_hash"));
  assert.ok(!action.includes("purchase_token_ciphertext"));
  assert.ok(!action.includes("purchase_token_nonce"));
  assert.ok(!action.includes("purchase_token_key_version"));
});

test("admin coins screen exposes a guarded Play Refunds review tab", async () => {
  const route = await read("../src/routes/admin.coins.tsx");
  assert.ok(route.includes('{ id: "refunds", label: "Play Refunds" }'));
  assert.ok(route.includes("<RefundReviewsTab />"));
  assert.ok(route.includes("Verify with Google Play"));
  assert.ok(route.includes("confirmVipCoinPlayRefund"));
  assert.ok(route.includes("ConfirmDialog"));
});


test("consume retry worker skips purchases in refund review", async () => {
  const worker = await read("../src/lib/vip-coins-consume-worker.ts");
  assert.ok(worker.includes('.eq("refund_review_state", "clear")'));
});

test("RTDN records void refund type and rejects stale OIDC identity tokens", async () => {
  const source = await read("../src/lib/google-play-rtdn.ts");
  assert.ok(source.includes("notification_type: voided?.refundType ?? null"));
  assert.ok(source.includes("claims.iat < Math.floor(Date.now() / 1000) - 3600"));
});

test("refund verification paginates Google voided purchases instead of misusing token filter", async () => {
  const source = await read("../src/lib/vip-coins-purchase.functions.ts");
  assert.ok(source.includes("tokenPagination?.nextPageToken"));
  assert.ok(source.includes('voidedUrl.searchParams.set("token", nextPageToken)'));
  assert.ok(source.includes('voidedUrl.searchParams.set("startTime"'));
  assert.ok(source.includes("purchase.purchased_at"));
  assert.ok(source.includes("purchase.order_id"));
});


test("canceled one-time product RTDN enters the voided-purchase review queue", async () => {
  const source = await read("../src/lib/google-play-rtdn.ts");
  assert.ok(source.includes('const kind = requiresReview ? "voided_purchase" : "one_time_product"'));
  assert.ok(source.includes("oneTime?.notificationType === 2"));
});


test("all staged purchase and RTDN table reads use the untyped server database client", async () => {
  const source = await read("../src/lib/vip-coins-purchase.functions.ts");
  assert.ok(!source.includes('supabaseAdmin\\n      .from("coin_play_'));
  assert.ok(source.includes('billingDb\n        .from("coin_play_purchases")') || source.includes('billingDb.from("coin_play_purchases")'));
  assert.ok(source.includes('billingDb\n      .from("coin_play_rtdn_events")') || source.includes('billingDb.from("coin_play_rtdn_events")'));
});


test("refund confirmation verifies product via Productsv2 and never auto-reverses partial quantities", async () => {
  const source = await read("../src/lib/vip-coins-purchase.functions.ts");
  assert.ok(source.includes("/purchases/productsv2/tokens/"));
  assert.ok(source.includes("item.productId === event.product_id"));
  assert.ok(source.includes('includeQuantityBasedPartialRefund", "true"'));
  assert.ok(source.includes("item.voidedQuantity == null"));
  assert.ok(source.includes("event.notification_type === 2"));
  assert.ok(source.includes("Date.now() - 30 * 86_400_000"));
  assert.ok(!source.includes("item.productId === event.product_id &&\n        item.voidedQuantity"));
});


test("encrypted purchase-token fields must be either all null or a complete valid triplet", async () => {
  const sql = await read("../drizzle/migrations/0025_vip_coins_encrypted_consume_retry.sql");
  assert.ok(sql.includes("purchase_token_ciphertext IS NULL AND purchase_token_nonce IS NULL AND purchase_token_key_version IS NULL"));
  assert.ok(sql.includes("purchase_token_ciphertext IS NOT NULL"));
  assert.ok(sql.includes("purchase_token_nonce IS NOT NULL"));
  assert.ok(sql.includes("purchase_token_key_version IS NOT NULL"));
  assert.ok(sql.includes("purchase_token_key_version > 0"));
});


test("consume retry worker rotates failed rows behind untouched pending purchases", async () => {
  const worker = await read("../src/lib/vip-coins-consume-worker.ts");
  assert.ok(worker.includes('.order("updated_at", { ascending: true })'));
  assert.ok(worker.includes('.order("purchase_token_hash", { ascending: true })'));
  assert.ok(worker.includes("if (!markedConsumed)"));
  assert.ok(worker.includes("now() + index * 1000"));
  assert.ok(worker.includes('.eq("consumption_state", "pending")'));
});

test("consume retry claims each purchase before working on it", async () => {
  const worker = await read("../src/lib/vip-coins-consume-worker.ts");
  assert.ok(worker.includes("now() + CLAIM_LEASE_MS"));
  assert.ok(worker.includes('.lte("updated_at", startedAt)'));
  assert.ok(worker.includes("if (claimError || !claimed?.length)"));
});

test("billing handlers run on the app's own server and take no database key from outside", async () => {
  const rtdn = await read("../src/lib/google-play-rtdn.ts");
  const worker = await read("../src/lib/vip-coins-consume-worker.ts");
  for (const source of [rtdn, worker]) {
    assert.ok(!source.includes("SUPABASE_SERVICE_ROLE_KEY"));
    assert.ok(!source.includes("SUPABASE_URL"));
    assert.ok(!source.includes("createClient("));
    assert.ok(source.includes('import("@/integrations/supabase/client.server")'));
  }
  const server = await read("../src/server.ts");
  assert.ok(!server.includes("scheduled"));
  assert.ok(!server.includes("google-play"));
  const wrangler = await read("../wrangler.jsonc");
  assert.ok(!wrangler.includes("crons"));
});

test("outside-facing billing addresses verify their caller before any work", async () => {
  const rtdnRoute = await read("../src/routes/api/public/google-play/rtdn.ts");
  assert.ok(rtdnRoute.includes('createFileRoute("/api/public/google-play/rtdn")'));
  assert.ok(rtdnRoute.includes("handleGooglePlayRtdn(request)"));
  const retryRoute = await read("../src/routes/api/public/vip-coins/consume-retry.ts");
  const check = retryRoute.indexOf("isAuthorizedScheduleCall(request.headers.get(\"authorization\")");
  const work = retryRoute.indexOf("await runVipCoinConsumeRetries()");
  assert.ok(check >= 0 && work > check);
  assert.ok(retryRoute.includes('{ status: 401 }'));
});

test("refund reversal audit rows cannot be removed through cascading foreign keys", async () => {
  const sql = await read("../drizzle/migrations/0027_vip_coins_refund_reversal_ledger.sql");
  assert.ok(sql.includes("REFERENCES public.coin_play_purchases(id) ON DELETE RESTRICT"));
  assert.ok(sql.includes("REFERENCES public.profiles(id) ON DELETE RESTRICT"));
  assert.ok(sql.includes("REFERENCES public.coin_transactions(id) ON DELETE RESTRICT"));
  assert.ok(!sql.includes("ON DELETE CASCADE"));
  assert.ok(!sql.includes("pg_trigger_depth()"));
  assert.ok(sql.includes("RAISE EXCEPTION 'Google Play refund reversal records cannot be changed or deleted'"));
});
