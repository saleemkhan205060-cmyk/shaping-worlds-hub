// Member-side VIP Coins. Browser-safe on purpose: the Android app has no
// website server, so every action is a database routine that identifies the
// member from their sign-in and reads the amounts from the admin settings.
// Nothing here ever sends an amount.
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { giftHistoryEntries, type GiftHistoryEntry, type SpendCategory, type SpendEffect } from "@/lib/coin-rules";

export type CoinItem = {
  id: string;
  category: SpendCategory;
  name: string;
  cost: number;
  duration_hours: number | null;
  icon: string | null;
  effect: SpendEffect | null;
};

export type CoinOverview =
  | { active: false }
  | {
      active: true;
      test_mode: boolean;
      balance: number;
      free_balance: number;
      purchased_balance: number;
      lifetime_earned: number;
      lifetime_spent: number;
      daily_coins: number;
      daily_available: boolean;
      referral_coins: number;
      referral_code: string;
      referrals_pending: number;
      referrals_rewarded: number;
      profile_reward_coins: number;
      profile_reward_available: boolean;
      profile_complete: boolean;
      has_approved_marriage_profile: boolean;
      items: CoinItem[];
      entitlements: { effect: SpendEffect; ends_at: string }[];
    };

export type CoinPerk = { user_id: string; effect: SpendEffect; marriage_profile_id: string | null };
export type CoinHistoryRow = {
  id: string;
  amount: number;
  balance_after: number;
  kind: string;
  reason: string;
  created_at: string;
};
export type ProfileGift = { item_name: string; icon: string | null; total: number };

/** The database's own message, without its error code prefix. */
function fail(error: { message?: string } | null): never {
  throw new Error(error?.message || "Something went wrong. Please try again.");
}

export async function fetchCoinOverview(): Promise<CoinOverview> {
  const { data, error } = await supabase.rpc("coin_member_overview");
  if (error) fail(error);
  const overview = data as unknown as CoinOverview | null;
  return overview && overview.active ? overview : { active: false };
}

export type CreatorRewardsOverview = {
  balance: number;
  lifetime_earned: number;
  cashout_enabled: false;
  cashout_status: "not_available";
};

const creatorRewardsDb = supabase as unknown as SupabaseClient;

export async function fetchCreatorRewardsOverview(): Promise<CreatorRewardsOverview> {
  const { data, error } = await creatorRewardsDb.rpc("creator_rewards_member_overview");
  if (error) fail(error);
  const result = data as unknown as CreatorRewardsOverview | null;
  return {
    balance: Number(result?.balance ?? 0),
    lifetime_earned: Number(result?.lifetime_earned ?? 0),
    cashout_enabled: false,
    cashout_status: "not_available",
  };
}

export async function claimDailyCoins(): Promise<{ amount: number; balance: number }> {
  const { data, error } = await supabase.rpc("coin_claim_daily_login");
  if (error) fail(error);
  return data as unknown as { amount: number; balance: number };
}

export async function claimProfileReward(): Promise<void> {
  const { error } = await supabase.rpc("coin_claim_profile_completed");
  if (error) fail(error);
}

export async function sendCoinGift(recipientId: string, itemId: string, requestId: string): Promise<{ balance: number; gift_id: string; duplicate?: boolean }> {
  const { data, error } = await supabase.rpc("coin_send_gift_once", {
    _recipient: recipientId,
    _item: itemId,
    _request_id: requestId,
  });
  if (error) fail(error);
  return data as unknown as { balance: number; gift_id: string; duplicate?: boolean };
}

export async function sendPhotoRose(recipientId: string, itemId: string, requestId: string, postId: string): Promise<{ balance: number; gift_id: string; duplicate?: boolean }> {
  const { data, error } = await supabase.rpc("coin_send_photo_rose", {
    _recipient: recipientId,
    _item: itemId,
    _request_id: requestId,
    _post: postId,
  });
  if (error) fail(error);
  return data as unknown as { balance: number; gift_id: string; duplicate?: boolean };
}

export async function fetchPhotoRoseCounts(postIds: string[]): Promise<Record<string, number>> {
  if (!postIds.length) return {};
  const { data, error } = await supabase.rpc("coin_photo_rose_counts", { _post_ids: postIds });
  if (error) fail(error);
  return Object.fromEntries((data ?? []).map((row: { post_id: string; rose_count: number }) => [row.post_id, Number(row.rose_count)]));
}

export async function buyCoinItem(itemId: string): Promise<{ effect: SpendEffect; ends_at: string; balance: number }> {
  const { data, error } = await supabase.rpc("coin_buy_item", { _item: itemId });
  if (error) fail(error);
  return data as unknown as { effect: SpendEffect; ends_at: string; balance: number };
}

/** Links a new member to an invite code. Returns the database's status word. */
export async function attachReferral(code: string): Promise<string> {
  const { data, error } = await supabase.rpc("coin_referral_attach", { _code: code });
  if (error) fail(error);
  return (data as { status?: string } | null)?.status ?? "unknown";
}

const HISTORY_PAGE = 30;

/** The member's own history: the access rules return only their rows. */
export async function fetchCoinHistory(userId: string, page: number): Promise<{ rows: CoinHistoryRow[]; more: boolean }> {
  const from = page * HISTORY_PAGE;
  const { data, error } = await supabase
    .from("coin_transactions")
    .select("id, amount, balance_after, kind, reason, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, from + HISTORY_PAGE);
  if (error) fail(error);
  const rows = (data ?? []).map((row) => ({
    ...row,
    amount: Number(row.amount),
    balance_after: Number(row.balance_after),
  }));
  return { rows: rows.slice(0, HISTORY_PAGE), more: rows.length > HISTORY_PAGE };
}

export async function fetchProfileGifts(userId: string): Promise<ProfileGift[]> {
  const { data, error } = await supabase.rpc("coin_profile_gifts", { _user_id: userId });
  if (error) return [];
  return (data ?? []).map((gift) => ({ item_name: gift.item_name, icon: gift.icon, total: Number(gift.total) }));
}

// Boosts and badges are the same for every screen, so one answer is shared for
// a few minutes instead of asking again on Home, Marriage and each profile.
const PERKS_TTL_MS = 5 * 60_000;
let perksCache: { at: number; viewer: string; promise: Promise<CoinPerk[]> } | null = null;

/** Who currently has a boost or the VIP badge. Empty while coins are off; never throws. */
export function fetchCoinPerks(viewerId: string | null | undefined): Promise<CoinPerk[]> {
  const viewer = viewerId ?? "guest";
  const now = Date.now();
  if (perksCache && perksCache.viewer === viewer && now - perksCache.at < PERKS_TTL_MS) return perksCache.promise;
  const promise = (async () => {
    try {
      const { data, error } = await supabase.rpc("coin_public_perks");
      if (error) return [];
      return (data ?? []) as CoinPerk[];
    } catch {
      return [];
    }
  })();
  perksCache = { at: now, viewer, promise };
  return promise;
}

export function clearCoinPerksCache(): void {
  perksCache = null;
}

/** Ids to list first for one effect, by member id and by Marriage Profile id. */
export async function fetchBoostedIds(
  viewerId: string | null | undefined,
  effect: SpendEffect,
): Promise<{ users: Set<string>; marriageProfiles: Set<string> }> {
  const perks = (await fetchCoinPerks(viewerId)).filter((perk) => perk.effect === effect);
  return {
    users: new Set(perks.map((perk) => perk.user_id)),
    marriageProfiles: new Set(perks.flatMap((perk) => (perk.marriage_profile_id ? [perk.marriage_profile_id] : []))),
  };
}


export type ProfileDesign = {
  id: string;
  design_type: "frame" | "cover" | "decoration";
  name: string;
  description: string | null;
  asset_url: string;
  preview_url: string | null;
  cost: number;
  owned: boolean;
  active: boolean;
};

// The profile-design routines come from migration 0017, which the generated
// database types do not list until it is applied, so these calls go through an
// untyped view of the same client and are typed by the return types below.
const designsDb = supabase as unknown as SupabaseClient;

export async function fetchProfileDesigns(): Promise<ProfileDesign[]> {
  const { data, error } = await designsDb.rpc("coin_member_profile_designs");
  if (error) fail(error);
  return (data ?? []) as ProfileDesign[];
}

export async function buyProfileDesign(id: string): Promise<{ design_id: string; balance: number }> {
  const { data, error } = await designsDb.rpc("coin_buy_profile_design", { _design: id });
  if (error) fail(error);
  return data as unknown as { design_id: string; balance: number };
}

export async function activateProfileDesign(id: string): Promise<{ design_id: string; design_type: ProfileDesign["design_type"] }> {
  const { data, error } = await designsDb.rpc("coin_activate_profile_design", { _design: id });
  if (error) fail(error);
  return data as unknown as { design_id: string; design_type: ProfileDesign["design_type"] };
}

export async function fetchActiveProfileDesigns(userId: string): Promise<{ design_type: ProfileDesign["design_type"]; asset_url: string; name: string }[]> {
  const { data, error } = await designsDb.rpc("coin_public_profile_designs", { _user_id: userId });
  if (error) return [];
  return (data ?? []) as { design_type: ProfileDesign["design_type"]; asset_url: string; name: string }[];
}

export type GiftFriend = { id: string; name: string; avatar_url: string | null };

/** Members the signed-in member follows, as the choices for sending a gift. */
export async function fetchGiftFriends(userId: string): Promise<GiftFriend[]> {
  const { data: follows, error } = await supabase
    .from("follows")
    .select("following_id, created_at")
    .eq("follower_id", userId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) fail(error);
  const ids = (follows ?? []).map((row) => row.following_id).filter((id) => id !== userId);
  if (ids.length === 0) return [];
  const { data: profiles, error: profileError } = await supabase
    .from("profiles")
    .select("id, display_name, username, avatar_url")
    .in("id", ids)
    .eq("is_banned", false)
    .eq("is_suspended", false);
  if (profileError) fail(profileError);
  const byId = new Map((profiles ?? []).map((p) => [p.id, p]));
  return ids.flatMap((id) => {
    const p = byId.get(id);
    return p ? [{ id, name: p.display_name || p.username || "Member", avatar_url: p.avatar_url }] : [];
  });
}

/** The member's sent and received gifts with the other member's name. */
export async function fetchGiftHistory(userId: string): Promise<GiftHistoryEntry[]> {
  const { data, error } = await supabase
    .from("coin_gifts")
    .select("id, sender_id, recipient_id, item_name, icon, cost, created_at")
    .or(`sender_id.eq.${userId},recipient_id.eq.${userId}`)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(30);
  if (error) fail(error);
  const rows = data ?? [];
  const others = Array.from(new Set(rows.map((row) => (row.sender_id === userId ? row.recipient_id : row.sender_id))));
  const names: Record<string, string> = {};
  if (others.length > 0) {
    const { data: profiles } = await supabase.from("profiles").select("id, display_name, username").in("id", others);
    (profiles ?? []).forEach((p) => {
      names[p.id] = p.display_name || p.username || "";
    });
  }
  return giftHistoryEntries(rows, userId, names);
}
