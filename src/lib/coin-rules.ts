// Browser-safe rules for VIP Coins. The database is the authority (see
// migration 0012); these checks give the admin a clear message first.
import { z } from "zod";

export const COIN_KINDS = [
  "daily_login",
  "referral",
  "activity",
  "admin_adjustment",
  "spend",
  "purchase",
] as const;
export type CoinKind = (typeof COIN_KINDS)[number];

export const COIN_KIND_LABELS: Record<CoinKind, string> = {
  daily_login: "Daily login",
  referral: "Referral",
  activity: "Activity reward",
  admin_adjustment: "Admin adjustment",
  spend: "Spend",
  purchase: "Purchase",
};

export const SPEND_CATEGORIES = ["gift", "boost", "vip_feature"] as const;
export type SpendCategory = (typeof SPEND_CATEGORIES)[number];
export const SPEND_CATEGORY_LABELS: Record<SpendCategory, string> = {
  gift: "Virtual gift",
  boost: "Profile boost",
  vip_feature: "VIP feature",
};

export const MAX_REWARD_COINS = 100_000;
export const MAX_ADJUSTMENT_COINS = 1_000_000;

const rewardCoins = z.number().int().min(0).max(MAX_REWARD_COINS);

export const coinSettingsSchema = z.object({
  enabled: z.boolean(),
  daily_login_coins: rewardCoins,
  referral_coins: rewardCoins,
});

export const activityRewardSchema = z.object({
  key: z.string().min(1).max(60),
  coins: rewardCoins,
  daily_limit: z.number().int().min(1).max(1000),
  enabled: z.boolean(),
});

export const coinPackageSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(80),
  coins: z.number().int().min(1).max(10_000_000),
  bonus_coins: z.number().int().min(0).max(10_000_000),
  price: z.number().min(0).max(99_999_999),
  currency: z.string().regex(/^[A-Z]{3}$/, "Use a 3-letter currency code such as USD"),
  play_product_id: z.string().trim().max(120).nullable(),
  enabled: z.boolean(),
  sort_order: z.number().int().min(0).max(9999),
});

export const spendItemSchema = z.object({
  id: z.string().uuid().optional(),
  category: z.enum(SPEND_CATEGORIES),
  name: z.string().trim().min(1).max(80),
  cost: z.number().int().min(1).max(10_000_000),
  duration_hours: z.number().int().min(1).max(8760).nullable(),
  enabled: z.boolean(),
  sort_order: z.number().int().min(0).max(9999),
});

export const coinAdjustmentSchema = z.object({
  userId: z.string().uuid(),
  amount: z
    .number()
    .int("Enter a whole number of coins")
    .refine((n) => n !== 0, "Enter an amount other than 0")
    .refine((n) => Math.abs(n) <= MAX_ADJUSTMENT_COINS, "An adjustment can be at most 1,000,000 coins"),
  reason: z.string().trim().min(3, "Enter a reason for this adjustment").max(500),
});

/** Why an adjustment cannot be sent, or null when it can. */
export function adjustmentProblem(amount: number, reason: string, balance: number): string | null {
  const parsed = coinAdjustmentSchema.safeParse({
    userId: "00000000-0000-4000-8000-000000000000",
    amount,
    reason,
  });
  if (!parsed.success) return parsed.error.issues[0]?.message ?? "Check the amount and reason";
  if (balance + amount < 0) return `This member only has ${formatCoins(balance)} coins`;
  return null;
}

export function formatCoins(n: number): string {
  return new Intl.NumberFormat("en-US").format(n);
}

export function signedCoins(n: number): string {
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatCoins(Math.abs(n))}`;
}
