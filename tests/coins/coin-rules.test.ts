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
