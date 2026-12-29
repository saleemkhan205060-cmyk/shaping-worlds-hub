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

/** What a boost or VIP feature does once a member has it. */
export const SPEND_EFFECTS = ["marriage_boost", "suggested_boost", "vip_badge"] as const;
export type SpendEffect = (typeof SPEND_EFFECTS)[number];
export const SPEND_EFFECT_LABELS: Record<SpendEffect, string> = {
  marriage_boost: "Marriage boost: listed first in Marriage",
  suggested_boost: "Suggested People boost: listed first on Home",
  vip_badge: "VIP badge next to the name",
};
/** The effects each catalogue type may have; a gift has none. */
export const EFFECTS_BY_CATEGORY: Record<SpendCategory, readonly SpendEffect[]> = {
  gift: [],
  boost: ["marriage_boost", "suggested_boost"],
  vip_feature: ["vip_badge"],
};

export const MAX_REWARD_COINS = 100_000;
export const MAX_ADJUSTMENT_COINS = 1_000_000;

const rewardCoins = z.number().int().min(0).max(MAX_REWARD_COINS);

export const coinSettingsSchema = z.object({
  enabled: z.boolean(),
  daily_login_coins: rewardCoins,
  referral_coins: rewardCoins,
  test_mode: z.boolean(),
  referral_daily_limit: z.number().int().min(1).max(1000),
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

export const spendItemSchema = z
  .object({
    id: z.string().uuid().optional(),
    category: z.enum(SPEND_CATEGORIES),
    name: z.string().trim().min(1).max(80),
    cost: z.number().int().min(1).max(10_000_000),
    duration_hours: z.number().int().min(1).max(8760).nullable(),
    icon: z.string().trim().min(1).max(16).nullable(),
    effect: z.enum(SPEND_EFFECTS).nullable(),
    enabled: z.boolean(),
    sort_order: z.number().int().min(0).max(9999),
  })
  .superRefine((item, ctx) => {
    const problem = spendItemProblem(item);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });

/** Why a catalogue item cannot be saved, or null when it can. */
export function spendItemProblem(item: {
  category: SpendCategory;
  effect: SpendEffect | null;
  duration_hours: number | null;
}): string | null {
  if (item.category === "gift") {
    return item.effect ? "A gift has no effect: it is only shown on the member's profile" : null;
  }
  if (!item.effect || !EFFECTS_BY_CATEGORY[item.category].includes(item.effect)) {
    return "Choose what this item does";
  }
  if (!item.duration_hours) return "Enter how many hours this item lasts";
  return null;
}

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

// ---------------- Member side ----------------

/** Whether a member can pay for something; the database decides again when they do. */
export function canAfford(balance: number, cost: number): boolean {
  return Number.isFinite(balance) && Number.isFinite(cost) && cost > 0 && balance >= cost;
}

/** An invite code as the database stores it, or null when the text is not one. */
export function normalizeReferralCode(value: string | null | undefined): string | null {
  const code = (value ?? "").trim().toUpperCase();
  return /^[A-Z0-9]{8}$/.test(code) ? code : null;
}

export function referralLink(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, "")}/?ref=${encodeURIComponent(code)}`;
}

/**
 * Members with an active boost come first; everyone keeps their existing
 * order inside each group, so a boost never reshuffles the rest of the list.
 */
export function sortBoostedFirst<T>(list: readonly T[], boosted: ReadonlySet<string>, idOf: (item: T) => string): T[] {
  if (boosted.size === 0) return [...list];
  return [...list.filter((item) => boosted.has(idOf(item))), ...list.filter((item) => !boosted.has(idOf(item)))];
}

/** "3 days", "5 hours" or "under an hour" until a boost or badge ends. */
export function timeLeftLabel(endsAt: string, now: number): string {
  const ms = new Date(endsAt).getTime() - now;
  if (!Number.isFinite(ms) || ms <= 0) return "ended";
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 1) return "under an hour";
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.floor(hours / 24);
  return `${days} days`;
}

/** A gift as the database records it. */
export type GiftRecord = {
  id: string;
  sender_id: string;
  recipient_id: string;
  item_name: string;
  icon: string | null;
  cost: number;
  created_at: string;
};

export type GiftHistoryEntry = {
  id: string;
  direction: "sent" | "received";
  other_id: string;
  other_name: string;
  item_name: string;
  icon: string | null;
  cost: number;
  created_at: string;
};

/**
 * A member's own gift history, newest first: who the gift went to or came
 * from, which gift and when. Rows the member is not part of are left out, so
 * an admin's wider read access never mixes other members' gifts in.
 */
export function giftHistoryEntries(
  rows: GiftRecord[],
  memberId: string,
  names: Record<string, string>,
): GiftHistoryEntry[] {
  return rows
    .filter((row) => row.sender_id === memberId || row.recipient_id === memberId)
    .map((row) => {
      const sent = row.sender_id === memberId;
      const other = sent ? row.recipient_id : row.sender_id;
      return {
        id: row.id,
        direction: sent ? ("sent" as const) : ("received" as const),
        other_id: other,
        other_name: names[other]?.trim() || "Member",
        item_name: row.item_name,
        icon: row.icon,
        cost: Number(row.cost),
        created_at: row.created_at,
      };
    })
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}
