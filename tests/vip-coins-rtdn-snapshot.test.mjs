import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("Drizzle journal and snapshot chain cover migrations 0023-0026", async () => {
  const journal = JSON.parse(await read("../drizzle/migrations/meta/_journal.json"));
  const entries = journal.entries.filter((entry) => entry.idx >= 23);
  assert.deepEqual(entries.map((entry) => entry.tag), [
    "0023_vip_coins_google_play_purchases",
    "0024_vip_coins_consume_retry",
    "0025_vip_coins_encrypted_consume_retry",
    "0026_vip_coins_google_play_rtdn_intake",
  ]);
  let previous = "c7d9e4b2-2b8e-4a71-9f3c-2a6d8b5e1f44";
  for (const index of [23, 24, 25, 26]) {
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
  for (const index of [23, 24, 25, 26]) {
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
  assert.ok(source.includes("refund_review_state: \"manual_review\""));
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
