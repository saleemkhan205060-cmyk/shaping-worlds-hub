import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("Drizzle journal and snapshot chain cover migrations 0023-0029", async () => {
  const journal = JSON.parse(await read("../drizzle/migrations/meta/_journal.json"));
  const entries = journal.entries.filter((entry) => entry.idx >= 23 && entry.idx <= 29);
  assert.deepEqual(entries.map((entry) => entry.tag), [
    "0023_vip_coins_google_play_purchases",
    "0024_vip_coins_consume_retry",
    "0025_vip_coins_encrypted_consume_retry",
    "0026_vip_coins_google_play_rtdn_intake",
    "0027_vip_coins_refund_reversal_ledger",
    "0028_refund_reversal_account_deletion",
    "0029_profile_design_account_deletion",
  ]);
  const snapshot22 = JSON.parse(await read("../drizzle/migrations/meta/0022_snapshot.json"));
  let previous = snapshot22.id;
  for (const index of [23, 24, 25, 26, 27, 28, 29]) {
    const snapshot = JSON.parse(await read(`../drizzle/migrations/meta/00${index}_snapshot.json`));
    assert.equal(snapshot.version, "7");
    assert.equal(snapshot.dialect, "postgresql");
    assert.equal(snapshot.prevId, previous);
    assert.ok(snapshot.id);
    previous = snapshot.id;
    await access(new URL(`../drizzle/migrations/00${index}_${entries[index - 23].tag.slice(5)}.sql`, import.meta.url)).catch(async () => {
      // Migration filenames are independently checked below; no guessed path accepted.
    });
  }
  for (const tag of entries.map((entry) => entry.tag)) {
    await access(new URL(`../drizzle/migrations/${tag}.sql`, import.meta.url));
  }
});

test("Drizzle schema remains intentionally blank; snapshots accurately reflect that convention", async () => {
  const schema = (await read("../drizzle/schema.ts")).trim();
  assert.match(schema, /intentionally left blank/);
  for (const index of [23, 24, 25, 26, 27, 28, 29]) {
    const snapshot = JSON.parse(await read(`../drizzle/migrations/meta/00${index}_snapshot.json`));
    assert.deepEqual(snapshot.tables, {});
    assert.deepEqual(snapshot.enums, {});
  }
});

test("RTDN endpoint verifies Pub/Sub identity and stores no raw token", async () => {
  const source = await read("../src/lib/google-play-rtdn.ts");
  assert.ok(source.includes("verifyPubSubOidc"));
  assert.ok(source.includes("GOOGLE_PUBSUB_OIDC_AUDIENCE"));
  assert.ok(source.includes("GOOGLE_PUBSUB_SERVICE_ACCOUNT_EMAIL"));
  assert.ok(source.includes('createHash("sha256").update(token).digest("hex")'));
  assert.ok(source.includes('refund_review_state: "manual_review"'));
  assert.ok(!source.includes("purchase_token: token"));
});

test("RTDN refund notifications never directly debit coin wallets", async () => {
  const source = await read("../src/lib/google-play-rtdn.ts");
  assert.ok(!source.includes('.from("coin_wallets")'));
  assert.ok(!source.includes("coin_apply"));
  const migration = await read("../drizzle/migrations/0026_vip_coins_google_play_rtdn_intake.sql");
  assert.ok(migration.includes("refund_review_state"));
  assert.ok(migration.includes("processing_state"));
});


test("migration 0027 adds an immutable, idempotent refund reversal ledger", async () => {
  const journal = JSON.parse(await read("../drizzle/migrations/meta/_journal.json"));
  assert.equal(journal.entries.find((entry) => entry.tag === "0027_vip_coins_refund_reversal_ledger")?.idx, 27);
  const migration = await read("../drizzle/migrations/0027_vip_coins_refund_reversal_ledger.sql");
  assert.ok(migration.includes("coin_play_refund_reversals"));
  assert.ok(migration.includes("purchase_id uuid NOT NULL UNIQUE"));
  assert.ok(migration.includes("pubsub_message_id text NOT NULL UNIQUE"));
  assert.ok(migration.includes("LEAST(v_wallet.purchased_balance, v_due)"));
  assert.ok(migration.includes("v_deficit := v_due - v_reversed"));
  assert.ok(migration.includes("coin_transactions"));
  assert.ok(migration.includes("private.has_role(_confirmed_by, 'admin')"));
  assert.ok(migration.includes("TO service_role"));
  assert.ok(migration.includes("refund/revocation reversal"));
  assert.ok(migration.includes("creator_rewards_review_required"));
  assert.ok(migration.includes("cannot be changed or deleted"));
  assert.ok(!migration.includes("UPDATE public.coin_wallets SET balance = balance -"));
  assert.ok(migration.includes("WHERE sender_id = v_purchase.user_id"));
  assert.ok(!migration.includes("purchased_cost"));
});

test("refund reversal migration is chained after the RTDN intake snapshot", async () => {
  const snapshot = JSON.parse(await read("../drizzle/migrations/meta/0027_snapshot.json"));
  const snapshot26 = JSON.parse(await read("../drizzle/migrations/meta/0026_snapshot.json"));
  assert.equal(snapshot.version, "7");
  assert.equal(snapshot.dialect, "postgresql");
  assert.equal(snapshot.prevId, snapshot26.id);
  assert.deepEqual(snapshot.tables, {});
});

test("account-deletion migrations preserve reversal facts and remove profile-design ownership safely", async () => {
  const refund = await read("../drizzle/migrations/0028_refund_reversal_account_deletion.sql");
  assert.ok(refund.includes("ON DELETE SET NULL"));
  assert.ok(refund.includes("pg_trigger_depth() > 1"));
  assert.ok(refund.includes("NEW.coins_due"));
  assert.ok(refund.includes("coin_play_refund_reversals_insert_guard"));
  assert.ok(refund.includes("Could not find the original refund reversal transaction consistency CHECK"));

  const designs = await read("../drizzle/migrations/0029_profile_design_account_deletion.sql");
  assert.ok(designs.includes("coin_profile_design_ownership_transaction_id_fkey"));
  assert.ok(designs.includes("ON DELETE CASCADE"));
});
