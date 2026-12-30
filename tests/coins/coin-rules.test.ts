import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import {
  adjustmentProblem,
  coinAdjustmentSchema,
  coinSettingsSchema,
  COIN_KINDS,
  signedCoins,
} from "../../src/lib/coin-rules";

const USER = "11111111-1111-4111-8111-111111111111";

describe("admin coin adjustment", () => {
  it("needs a reason", () => {
    expect(adjustmentProblem(50, "  ", 0)).toBe("Enter a reason for this adjustment");
    expect(adjustmentProblem(50, "Welcome bonus", 0)).toBeNull();
  });
  it("refuses zero, fractions and more than 1,000,000 coins", () => {
    expect(adjustmentProblem(0, "Correction", 10)).not.toBeNull();
    expect(adjustmentProblem(1.5, "Correction", 10)).not.toBeNull();
    expect(adjustmentProblem(1_000_001, "Correction", 10)).not.toBeNull();
    expect(adjustmentProblem(1_000_000, "Correction", 10)).toBeNull();
  });
  it("cannot take a balance below zero", () => {
    expect(adjustmentProblem(-11, "Correction", 10)).toBe("This member only has 10 coins");
    expect(adjustmentProblem(-10, "Correction", 10)).toBeNull();
  });
  it("trims the reason sent to the server", () => {
    expect(coinAdjustmentSchema.parse({ userId: USER, amount: 5, reason: "  Gift  " }).reason).toBe("Gift");
  });
});

describe("coin settings", () => {
  it("accepts only whole rewards from 0 to 100,000", () => {
    const base = {
      enabled: false,
      daily_login_coins: 10,
      referral_coins: 50,
      test_mode: false,
      referral_daily_limit: 10,
    };
    expect(coinSettingsSchema.safeParse(base).success).toBe(true);
    expect(coinSettingsSchema.safeParse({ ...base, daily_login_coins: -1 }).success).toBe(false);
    expect(coinSettingsSchema.safeParse({ ...base, referral_coins: 100_001 }).success).toBe(false);
    expect(coinSettingsSchema.safeParse({ ...base, daily_login_coins: 2.5 }).success).toBe(false);
  });
  it("has no way to switch purchases on", () => {
    const parsed = coinSettingsSchema.parse({
      enabled: false, daily_login_coins: 1, referral_coins: 1,
      test_mode: false, referral_daily_limit: 10, purchases_enabled: true,
    });
    expect("purchases_enabled" in parsed).toBe(false);
  });
});

describe("coin rules the owner set", () => {
  it("has no transfer, withdrawal or ad reward type", () => {
    for (const kind of COIN_KINDS) expect(kind).not.toMatch(/transfer|withdraw|cash|ad_|ads/);
  });
  it("lets the admin code change balances only through the adjustment routine", () => {
    const src = readFileSync("src/lib/coins-admin.functions.ts", "utf8") + readFileSync("src/lib/coins.server.ts", "utf8");
    expect(src).not.toMatch(/from\("coin_(wallets|transactions)"\)\s*\.(insert|update|upsert|delete)/);
    expect(src).toContain('rpc("coin_admin_adjust"');
  });
  it("shows signed amounts", () => {
    expect(signedCoins(1500)).toBe("+1,500");
    expect(signedCoins(-20)).toBe("−20");
  });
});

describe("gift history", () => {
  const ME = "11111111-1111-4111-8111-111111111111";
  const FRIEND = "22222222-2222-4222-8222-222222222222";
  const OTHER = "33333333-3333-4333-8333-333333333333";
  const row = (id: string, sender: string, recipient: string, at: string) => ({
    id, sender_id: sender, recipient_id: recipient, item_name: "Rose", icon: "🌹", cost: 5, created_at: at,
  });
  it("shows sender, recipient, gift name and date, newest first", async () => {
    const { giftHistoryEntries } = await import("../../src/lib/coin-rules");
    const entries = giftHistoryEntries(
      [row("a", ME, FRIEND, "2026-12-01T10:00:00Z"), row("b", FRIEND, ME, "2026-12-02T10:00:00Z")],
      ME,
      { [FRIEND]: "Amina" },
    );
    expect(entries.map((e) => [e.id, e.direction, e.other_id, e.other_name, e.item_name, e.cost, e.created_at])).toEqual([
      ["b", "received", FRIEND, "Amina", "Rose", 5, "2026-12-02T10:00:00Z"],
      ["a", "sent", FRIEND, "Amina", "Rose", 5, "2026-12-01T10:00:00Z"],
    ]);
  });
  it("leaves out gifts between other members", async () => {
    const { giftHistoryEntries } = await import("../../src/lib/coin-rules");
    expect(giftHistoryEntries([row("c", FRIEND, OTHER, "2026-12-03T10:00:00Z")], ME, {})).toEqual([]);
  });
});


describe("gift-send idempotency migration", () => {
  const sql = readFileSync("drizzle/migrations/0021_vip_coin_gift_idempotency.sql", "utf8");

  it("enforces one gift per sender and request ID", () => {
    expect(sql).toContain("CREATE UNIQUE INDEX coin_gifts_sender_request_uidx");
    expect(sql).toContain("ON public.coin_gifts (sender_id, request_id)");
  });

  it("checks a repeated request before debiting the wallet", () => {
    const duplicateLookup = sql.indexOf("WHERE g.sender_id = v_uid AND g.request_id = _request_id");
    const debit = sql.indexOf("private.coin_apply(v_uid, -v_item.cost");
    expect(sql).toContain("pg_catalog.pg_advisory_xact_lock");
    expect(duplicateLookup).toBeGreaterThan(-1);
    expect(debit).toBeGreaterThan(duplicateLookup);
  });
});


describe("Creator Rewards migration", () => {
  const sql = readFileSync("drizzle/migrations/0022_creator_rewards_from_purchased_gifts.sql", "utf8");

  it("records only the Purchased Coins portion as Creator Rewards", () => {
    expect(sql).toContain("v_purchased_spent := GREATEST(v_purchased_before - v_purchased_after, 0)");
    expect(sql).toContain("v_reward_amount := v_purchased_spent");
    expect(sql).toContain("purchased_cost, creator_reward_amount");
  });

  it("keeps retries idempotent and checks duplicates before spending", () => {
    const duplicateLookup = sql.indexOf("WHERE g.sender_id = v_uid AND g.request_id = _request_id");
    const debit = sql.indexOf("private.coin_apply(v_uid, -v_item.cost");
    expect(sql).toContain("pg_catalog.pg_advisory_xact_lock");
    expect(duplicateLookup).toBeGreaterThan(-1);
    expect(debit).toBeGreaterThan(duplicateLookup);
    expect(sql).toContain("gift_id uuid UNIQUE REFERENCES public.coin_gifts(id) ON DELETE SET NULL");
    expect(sql).toContain("user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE");
    expect(sql).toContain("OLD.gift_id IS NOT NULL AND NEW.gift_id IS NULL");
    expect(sql).toContain("pg_trigger_depth() > 1");
    expect(sql).not.toContain("recipient_reward_balance");
  });

  it("does not enable cash withdrawal or a cash conversion rate", () => {
    expect(sql).toContain("'cashout_enabled', false");
    expect(sql).toContain("'cashout_status', 'not_available'");
    expect(sql).not.toMatch(/exchange_rate|sar_per_reward|withdrawal_request/i);
  });
});


describe("Creator Rewards migration registration", () => {
  it("registers migration 0022 in the Drizzle journal", () => {
    const journal = readFileSync("drizzle/migrations/meta/_journal.json", "utf8");
    expect(journal).toContain('"tag": "0022_creator_rewards_from_purchased_gifts"');
  });

  it("documents that the registered migration still requires owner approval", () => {
    const sql = readFileSync("drizzle/migrations/0022_creator_rewards_from_purchased_gifts.sql", "utf8");
    expect(sql).toContain("Do not apply to production until the owner explicitly approves the migration.");
  });
});
