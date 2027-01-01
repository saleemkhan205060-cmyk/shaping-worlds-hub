import { afterEach, describe, expect, it } from "bun:test";
import { createCipheriv, createHash, createSign, generateKeyPairSync, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { handleGooglePlayRtdn } from "../../src/lib/google-play-rtdn";
import { isAuthorizedScheduleCall, runVipCoinConsumeRetries } from "../../src/lib/vip-coins-consume-worker";

type Row = Record<string, unknown>;
type Filter = (row: Row) => boolean;

/** In-memory stand-in for the two billing tables and the consumed-state routine. */
function fakeDb(seed: { purchases?: Row[]; events?: Row[] } = {}) {
  const tables: Record<string, Row[]> = {
    coin_play_purchases: seed.purchases ?? [],
    coin_play_rtdn_events: seed.events ?? [],
  };
  const log: string[] = [];
  const hooks: { afterSelect?: () => void } = {};
  class Query {
    private filters: Filter[] = [];
    private op: "select" | "update" | "insert" = "select";
    private payload: Row = {};
    private returning = false;
    private head = false;
    private max = Infinity;
    constructor(private table: string) {}
    select(_cols: string, options?: { head?: boolean }) {
      if (this.op === "select") this.head = options?.head === true;
      else this.returning = true;
      return this;
    }
    update(payload: Row) { this.op = "update"; this.payload = payload; return this; }
    insert(payload: Row) { this.op = "insert"; this.payload = payload; return this; }
    eq(col: string, value: unknown) { this.filters.push((r) => r[col] === value); return this; }
    lte(col: string, value: string) { this.filters.push((r) => String(r[col]) <= value); return this; }
    not(col: string) { this.filters.push((r) => r[col] != null); return this; }
    order() { return this; }
    limit(n: number) { this.max = n; return this; }
    private run() {
      const rows = tables[this.table] ?? [];
      if (this.op === "insert") {
        log.push(`insert ${this.table}`);
        if (rows.some((r) => r["pubsub_message_id"] === this.payload["pubsub_message_id"])) {
          return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } };
        }
        rows.push({ ...this.payload });
        return { data: null, error: null };
      }
      const matched = rows.filter((r) => this.filters.every((f) => f(r)));
      if (this.op === "update") {
        log.push(`update ${this.table} ${Object.keys(this.payload).join(",")}`);
        for (const r of matched) Object.assign(r, this.payload);
        return { data: this.returning ? matched.map((r) => ({ ...r })) : null, error: null };
      }
      if (this.head) return { data: null, count: matched.length, error: null };
      const sorted = [...matched].sort((a, b) =>
        String(a["updated_at"]).localeCompare(String(b["updated_at"])) ||
        String(a["purchase_token_hash"]).localeCompare(String(b["purchase_token_hash"])));
      const result = { data: sorted.slice(0, this.max).map((r) => ({ ...r })), error: null };
      hooks.afterSelect?.();
      return result;
    }
    then<T>(resolve: (value: unknown) => T) { return Promise.resolve(this.run()).then(resolve); }
  }
  const db = {
    from: (table: string) => new Query(table),
    rpc: async (name: string, args: Row) => {
      log.push(`rpc ${name}`);
      if (name !== "coin_play_mark_consumed") return { data: null, error: { message: "unknown routine" } };
      const row = tables["coin_play_purchases"]?.find((r) =>
        r["purchase_token_hash"] === args["_purchase_token_hash"] && r["status"] === "credited");
      if (!row) return { data: false, error: null };
      row["consumption_state"] = "consumed";
      return { data: true, error: null };
    },
  };
  return { db: db as unknown as SupabaseClient, tables, log, hooks };
}

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const privatePem = keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const sha = (value: string) => createHash("sha256").update(value).digest("hex");

// ---------------------------------------------------------------- consume retry

const ENCRYPTION_KEY = "ab".repeat(32);
const RETRY_ENV = {
  GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: "play@example.iam", private_key: privatePem }),
  GOOGLE_PLAY_PACKAGE_NAME: "app.lovable.vip_life.twa",
  VIP_PLAY_TOKEN_ENCRYPTION_KEY: ENCRYPTION_KEY,
};
const NOW = Date.parse("2027-01-01T06:00:00.000Z");

function purchase(token: string, over: Row = {}): Row {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(ENCRYPTION_KEY, "hex"), nonce);
  const packed = Buffer.concat([cipher.update(token, "utf8"), cipher.final(), cipher.getAuthTag()]);
  return {
    purchase_token_hash: sha(token), product_id: "coins_100", status: "credited",
    consumption_state: "pending", refund_review_state: "clear",
    purchase_token_ciphertext: packed.toString("hex"), purchase_token_nonce: nonce.toString("hex"),
    purchase_token_key_version: 1, updated_at: "2027-01-01T05:00:00.000Z", ...over,
  };
}

/** Google stand-in: records every address called, answers consume with the given result. */
function stubGoogle(consume: (url: string) => Promise<boolean> | boolean, alreadyConsumed = false) {
  const urls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    urls.push(url);
    if (url.includes("oauth2.googleapis.com/token")) return Response.json({ access_token: "test-access" });
    if (url.endsWith(":consume")) return new Response("{}", { status: (await consume(url)) ? 200 : 500 });
    return Response.json({
      productLineItem: [{ productOfferDetails: {
        consumptionState: alreadyConsumed ? "CONSUMPTION_STATE_CONSUMED" : "CONSUMPTION_STATE_YET_TO_BE_CONSUMED",
      } }],
    });
  }) as typeof fetch;
  return urls;
}

describe("scheduled consume retry", () => {
  it("refuses a call without the server's scheduling credential", () => {
    expect(isAuthorizedScheduleCall("Bearer right-key", "right-key")).toBe(true);
    expect(isAuthorizedScheduleCall("Bearer wrong-key", "right-key")).toBe(false);
    expect(isAuthorizedScheduleCall("right-key", "right-key")).toBe(false);
    expect(isAuthorizedScheduleCall(null, "right-key")).toBe(false);
    expect(isAuthorizedScheduleCall("Bearer ", "right-key")).toBe(false);
    expect(isAuthorizedScheduleCall("Bearer anything", undefined)).toBe(false);
  });

  it("does nothing, and needs no Google settings, when no purchase is waiting", async () => {
    const urls = stubGoogle(() => true);
    const { db } = fakeDb();
    expect(await runVipCoinConsumeRetries({ db, now: () => NOW }))
      .toEqual({ attempted: 0, consumed: 0, failed: 0, skipped: 0, remaining: 0 });
    expect(urls).toEqual([]);
  });

  it("marks a consumed purchase through the database routine and keeps its encrypted token", async () => {
    stubGoogle(() => true);
    const row = purchase("token-one-aaaaaaaaaaaaaaaaaaaa");
    const { db, log } = fakeDb({ purchases: [row] });
    const result = await runVipCoinConsumeRetries({ db, env: RETRY_ENV, now: () => NOW });
    expect(result).toEqual({ attempted: 1, consumed: 1, failed: 0, skipped: 0, remaining: 0 });
    expect(row["consumption_state"]).toBe("consumed");
    expect(row["purchase_token_ciphertext"]).not.toBeNull();
    expect(log).toContain("rpc coin_play_mark_consumed");
    expect(log.some((entry) => entry.includes("consumption_state"))).toBe(false);
  });

  it("treats a purchase Google already consumed as consumed", async () => {
    stubGoogle(() => false, true);
    const row = purchase("token-two-aaaaaaaaaaaaaaaaaaaa");
    const { db } = fakeDb({ purchases: [row] });
    const result = await runVipCoinConsumeRetries({ db, env: RETRY_ENV, now: () => NOW });
    expect(result.consumed).toBe(1);
    expect(row["consumption_state"]).toBe("consumed");
  });

  it("leaves a purchase waiting and releases it for the next run when Google fails", async () => {
    stubGoogle(() => false);
    const row = purchase("token-three-aaaaaaaaaaaaaaaaaa");
    const { db, log } = fakeDb({ purchases: [row] });
    const result = await runVipCoinConsumeRetries({ db, env: RETRY_ENV, now: () => NOW });
    expect(result).toEqual({ attempted: 1, consumed: 0, failed: 1, skipped: 0, remaining: 1 });
    expect(row["consumption_state"]).toBe("pending");
    expect(row["updated_at"]).toBe(new Date(NOW).toISOString());
    expect(log).not.toContain("rpc coin_play_mark_consumed");
  });

  it("never sends a purchase under refund review to Google", async () => {
    const urls = stubGoogle(() => true);
    const row = purchase("token-four-aaaaaaaaaaaaaaaaaaa", { refund_review_state: "manual_review" });
    const { db } = fakeDb({ purchases: [row] });
    const result = await runVipCoinConsumeRetries({ db, env: RETRY_ENV, now: () => NOW });
    expect(result.attempted).toBe(0);
    expect(urls).toEqual([]);
    expect(row["consumption_state"]).toBe("pending");
  });

  it("skips a purchase another run claimed after it was listed", async () => {
    const urls = stubGoogle(() => true);
    const row = purchase("token-five-aaaaaaaaaaaaaaaaaaa");
    const { db, hooks } = fakeDb({ purchases: [row] });
    hooks.afterSelect = () => {
      hooks.afterSelect = undefined;
      row["updated_at"] = new Date(NOW + 600_000).toISOString(); // the other run's claim
    };
    const result = await runVipCoinConsumeRetries({ db, env: RETRY_ENV, now: () => NOW });
    expect(result).toMatchObject({ attempted: 1, consumed: 0, failed: 0, skipped: 1 });
    expect(urls.some((url) => url.endsWith(":consume"))).toBe(false);
    expect(row["consumption_state"]).toBe("pending");
  });

  it("a second run started while the first is working sends nothing to Google twice", async () => {
    const row = purchase("token-six-aaaaaaaaaaaaaaaaaaaa");
    const { db } = fakeDb({ purchases: [row] });
    let second: Awaited<ReturnType<typeof runVipCoinConsumeRetries>> | undefined;
    const urls = stubGoogle(async () => {
      second = await runVipCoinConsumeRetries({ db, env: RETRY_ENV, now: () => NOW + 1000 });
      return true;
    });
    const first = await runVipCoinConsumeRetries({ db, env: RETRY_ENV, now: () => NOW });
    expect(first.consumed).toBe(1);
    expect(second?.attempted).toBe(0);
    expect(urls.filter((url) => url.endsWith(":consume")).length).toBe(1);
  });

  it("handles at most 10 purchases in one run", async () => {
    stubGoogle(() => true);
    const purchases = Array.from({ length: 12 }, (_, i) => purchase(`token-batch-${i}-aaaaaaaaaaaaaaaa`));
    const { db } = fakeDb({ purchases });
    const result = await runVipCoinConsumeRetries({ db, env: RETRY_ENV, now: () => NOW });
    expect(result).toMatchObject({ attempted: 10, consumed: 10, remaining: 2 });
  });
});

// ---------------------------------------------------------- refund notifications

const RTDN_ENV = {
  GOOGLE_PLAY_PACKAGE_NAME: "app.lovable.vip_life.twa",
  GOOGLE_PUBSUB_OIDC_AUDIENCE: "https://viplifes.com/api/public/google-play/rtdn",
  GOOGLE_PUBSUB_SERVICE_ACCOUNT_EMAIL: "push@example.iam.gserviceaccount.com",
};
const KID = "test-key-1";

function stubGoogleKeys(publicKey = keys.publicKey) {
  globalThis.fetch = (async () =>
    Response.json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: KID }] })) as unknown as typeof fetch;
}

function identityToken(claims: Row = {}, signingPem = privatePem) {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const enc = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = enc({ alg: "RS256", kid: KID, typ: "JWT" }) + "." + enc({
    iss: "https://accounts.google.com", aud: RTDN_ENV.GOOGLE_PUBSUB_OIDC_AUDIENCE,
    email: RTDN_ENV.GOOGLE_PUBSUB_SERVICE_ACCOUNT_EMAIL, email_verified: true,
    iat: nowSeconds - 5, exp: nowSeconds + 600, ...claims,
  });
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned); signer.end();
  return unsigned + "." + signer.sign(signingPem).toString("base64url");
}

function notification(payload: Row, messageId = "msg-1", token: string | null = identityToken()) {
  const data = Buffer.from(JSON.stringify({
    version: "1.0", packageName: "app.lovable.vip_life.twa", eventTimeMillis: "1798783200000", ...payload,
  })).toString("base64");
  return new Request("https://viplifes.com/api/public/google-play/rtdn", {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ message: { messageId, data } }),
  });
}

const PLAY_TOKEN = "play-purchase-token-aaaaaaaaaaaa";
const voided = { voidedPurchaseNotification: { purchaseToken: PLAY_TOKEN, productId: "coins_100", refundType: 1 } };

describe("Google Play refund notifications", () => {
  it("queues a refund for admin review without storing the purchase token or touching coins", async () => {
    stubGoogleKeys();
    const bought = purchase(PLAY_TOKEN, { consumption_state: "consumed" });
    const { db, tables, log } = fakeDb({ purchases: [bought] });
    const response = await handleGooglePlayRtdn(notification(voided), { env: RTDN_ENV, db });
    expect(response.status).toBe(204);
    const event = tables["coin_play_rtdn_events"]?.[0];
    expect(event).toMatchObject({
      pubsub_message_id: "msg-1", notification_kind: "voided_purchase",
      processing_state: "review_required", purchase_token_hash: sha(PLAY_TOKEN), notification_type: 1,
    });
    expect(JSON.stringify(event)).not.toContain(PLAY_TOKEN);
    expect(bought["refund_review_state"]).toBe("manual_review");
    expect(bought["status"]).toBe("credited");
    expect(log.some((entry) => entry.startsWith("rpc"))).toBe(false);
  });

  it("stores a repeated notification once", async () => {
    stubGoogleKeys();
    const { db, tables } = fakeDb({ purchases: [purchase(PLAY_TOKEN)] });
    expect((await handleGooglePlayRtdn(notification(voided), { env: RTDN_ENV, db })).status).toBe(204);
    expect((await handleGooglePlayRtdn(notification(voided), { env: RTDN_ENV, db })).status).toBe(204);
    expect(tables["coin_play_rtdn_events"]?.length).toBe(1);
  });

  it("records a normal purchase notification without flagging the purchase", async () => {
    stubGoogleKeys();
    const bought = purchase(PLAY_TOKEN);
    const { db, tables } = fakeDb({ purchases: [bought] });
    const body = { oneTimeProductNotification: { notificationType: 1, purchaseToken: PLAY_TOKEN, sku: "coins_100" } };
    expect((await handleGooglePlayRtdn(notification(body), { env: RTDN_ENV, db })).status).toBe(204);
    expect(tables["coin_play_rtdn_events"]?.[0]).toMatchObject({ notification_kind: "one_time_product", processing_state: "received" });
    expect(bought["refund_review_state"]).toBe("clear");
  });

  it("stores nothing for a caller that is not Google's configured Pub/Sub identity", async () => {
    stubGoogleKeys();
    const stranger = generateKeyPairSync("rsa", { modulusLength: 2048 })
      .privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const attempts: Array<string | null> = [
      null,
      "not-a-token",
      identityToken({ aud: "https://viplifes.com/api/google-play/rtdn" }),
      identityToken({ email: "someone-else@example.com" }),
      identityToken({ email_verified: false }),
      identityToken({ exp: Math.floor(Date.now() / 1000) - 10 }),
      identityToken({ iat: Math.floor(Date.now() / 1000) - 7200 }),
      identityToken({ iss: "https://evil.example" }),
      identityToken({}, stranger),
    ];
    const bought = purchase(PLAY_TOKEN);
    const { db, tables } = fakeDb({ purchases: [bought] });
    for (const token of attempts) {
      const response = await handleGooglePlayRtdn(notification(voided, "msg-x", token), { env: RTDN_ENV, db });
      expect(response.status).toBe(401);
    }
    expect(tables["coin_play_rtdn_events"]?.length).toBe(0);
    expect(bought["refund_review_state"]).toBe("clear");
  });

  it("refuses everything while its settings are missing", async () => {
    const { db, tables } = fakeDb();
    const saved = process.env.GOOGLE_PUBSUB_OIDC_AUDIENCE;
    delete process.env.GOOGLE_PUBSUB_OIDC_AUDIENCE;
    try {
      const response = await handleGooglePlayRtdn(notification(voided), { db });
      expect(response.status).toBe(503);
    } finally {
      if (saved !== undefined) process.env.GOOGLE_PUBSUB_OIDC_AUDIENCE = saved;
    }
    expect(tables["coin_play_rtdn_events"]?.length).toBe(0);
  });

  it("rejects a notification for another app", async () => {
    stubGoogleKeys();
    const { db, tables } = fakeDb();
    const response = await handleGooglePlayRtdn(notification({ ...voided, packageName: "com.other.app" }), { env: RTDN_ENV, db });
    expect(response.status).toBe(400);
    expect(tables["coin_play_rtdn_events"]?.length).toBe(0);
  });
});
