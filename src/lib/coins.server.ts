// Server-only VIP Coins admin work. Balances change only through the
// database routine coin_admin_adjust; nothing here writes wallets or the ledger.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

type Json = Record<string, unknown>;

export async function assertCoinAdmin(
  // The signed-in member's own client, so the role is read under their access rules.
  supabase: { from: (table: "user_roles") => any },
  userId: string,
) {
  const { data, error } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "admin")
    .maybeSingle();
  if (error) throw new Error("Role check failed");
  if (!data) throw new Error("Forbidden: admin only");
}

async function logCoinAction(adminId: string, action: string, targetId: string | null, details: Json) {
  const { error } = await supabaseAdmin.from("admin_activity_logs").insert({
    admin_id: adminId,
    action,
    target_type: "vip_coins",
    target_id: targetId,
    details: details as never,
  });
  if (error) throw new Error(`VIP Coins action was saved, but its audit log failed (${action}): ${error.message}`);
}

export async function readCoinConfig() {
  const [settings, rewards, packages, spend, totals] = await Promise.all([
    supabaseAdmin.from("coin_settings").select("*").eq("id", 1).single(),
    supabaseAdmin.from("coin_activity_rewards").select("*").order("sort_order"),
    supabaseAdmin.from("coin_packages").select("*").order("sort_order").order("created_at"),
    supabaseAdmin.from("coin_spend_items").select("*").order("category").order("sort_order").order("created_at"),
    supabaseAdmin.rpc("coin_admin_totals"),
  ]);
  const failed = [settings, rewards, packages, spend, totals].find((r) => r.error);
  if (failed?.error) throw new Error(failed.error.message);
  const t = totals.data?.[0];
  return {
    settings: settings.data!,
    rewards: rewards.data ?? [],
    packages: packages.data ?? [],
    spendItems: spend.data ?? [],
    totals: {
      wallets: Number(t?.wallets ?? 0),
      totalBalance: Number(t?.total_balance ?? 0),
      totalCredited: Number(t?.total_credited ?? 0),
      totalDebited: Number(t?.total_debited ?? 0),
      transactions: Number(t?.transactions ?? 0),
    },
  };
}

export async function saveCoinSettings(
  adminId: string,
  input: {
    enabled: boolean;
    daily_login_coins: number;
    referral_coins: number;
    test_mode: boolean;
    referral_daily_limit: number;
  },
) {
  const { error } = await supabaseAdmin
    .from("coin_settings")
    .update({ ...input, updated_by: adminId })
    .eq("id", 1);
  if (error) throw new Error(error.message);
  await logCoinAction(adminId, "coin_settings_update", null, input);
}

export async function saveActivityReward(
  adminId: string,
  input: { key: string; coins: number; daily_limit: number; enabled: boolean },
) {
  const { key, ...values } = input;
  const { data, error } = await supabaseAdmin
    .from("coin_activity_rewards")
    .update(values)
    .eq("key", key)
    .select("key");
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error("Unknown activity reward");
  await logCoinAction(adminId, "coin_activity_reward_update", key, values);
}

type PackageInput = {
  id?: string | undefined;
  name: string;
  coins: number;
  bonus_coins: number;
  price: number;
  currency: string;
  play_product_id: string | null;
  enabled: boolean;
  sort_order: number;
};

export async function saveCoinPackage(adminId: string, input: PackageInput) {
  const { id, ...values } = input;
  const row = { ...values, play_product_id: values.play_product_id || null };
  const q = id
    ? supabaseAdmin.from("coin_packages").update(row).eq("id", id).select("id")
    : supabaseAdmin.from("coin_packages").insert(row).select("id");
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const savedId = data?.[0]?.id;
  if (!savedId) throw new Error("Package not found");
  await logCoinAction(adminId, id ? "coin_package_update" : "coin_package_create", savedId, row);
}

export async function removeCoinPackage(adminId: string, id: string) {
  const { error } = await supabaseAdmin.from("coin_packages").delete().eq("id", id);
  if (error) throw new Error(error.message);
  await logCoinAction(adminId, "coin_package_delete", id, {});
}

type SpendInput = {
  id?: string | undefined;
  category: "gift" | "boost" | "vip_feature";
  name: string;
  cost: number;
  duration_hours: number | null;
  icon: string | null;
  effect: "marriage_boost" | "suggested_boost" | "vip_badge" | null;
  enabled: boolean;
  sort_order: number;
};

export async function saveSpendItem(adminId: string, input: SpendInput) {
  const { id, ...row } = input;
  const q = id
    ? supabaseAdmin.from("coin_spend_items").update(row).eq("id", id).select("id")
    : supabaseAdmin.from("coin_spend_items").insert(row).select("id");
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const savedId = data?.[0]?.id;
  if (!savedId) throw new Error("Item not found");
  await logCoinAction(adminId, id ? "coin_spend_item_update" : "coin_spend_item_create", savedId, row);
}

export async function removeSpendItem(adminId: string, id: string) {
  const { error } = await supabaseAdmin.from("coin_spend_items").delete().eq("id", id);
  if (error) throw new Error(error.message);
  await logCoinAction(adminId, "coin_spend_item_delete", id, {});
}

const PAGE = 20;
const EMPTY_WALLET = { balance: 0, lifetime_earned: 0, lifetime_spent: 0 };

export async function readWallets(input: { search: string; page: number; holdersOnly: boolean }) {
  const from = input.page * PAGE;
  const to = from + PAGE - 1;
  const profileCols = "id, display_name, username, avatar_url, is_banned, is_suspended";

  if (input.holdersOnly) {
    const { data: wallets, count, error } = await supabaseAdmin
      .from("coin_wallets")
      .select("user_id, balance, lifetime_earned, lifetime_spent", { count: "exact" })
      .gt("balance", 0)
      .order("balance", { ascending: false })
      .order("user_id")
      .range(from, to);
    if (error) throw new Error(error.message);
    const ids = (wallets ?? []).map((w) => w.user_id);
    const { data: profiles, error: pErr } = ids.length
      ? await supabaseAdmin.from("profiles").select(profileCols).in("id", ids)
      : { data: [], error: null };
    if (pErr) throw new Error(pErr.message);
    const byId = new Map((profiles ?? []).map((p) => [p.id, p]));
    return {
      pageSize: PAGE,
      count: count ?? 0,
      rows: (wallets ?? []).map((w) => ({
        id: w.user_id,
        display_name: byId.get(w.user_id)?.display_name ?? null,
        username: byId.get(w.user_id)?.username ?? null,
        avatar_url: byId.get(w.user_id)?.avatar_url ?? null,
        is_banned: byId.get(w.user_id)?.is_banned ?? false,
        is_suspended: byId.get(w.user_id)?.is_suspended ?? false,
        balance: Number(w.balance),
        lifetime_earned: Number(w.lifetime_earned),
        lifetime_spent: Number(w.lifetime_spent),
      })),
    };
  }

  let q = supabaseAdmin
    .from("profiles")
    .select(profileCols, { count: "exact" })
    .order("created_at", { ascending: false })
    .order("id")
    .range(from, to);
  // Keep only characters that cannot change the meaning of the filter.
  const term = input.search.replace(/[^\p{L}\p{N} _.@-]/gu, "").trim().slice(0, 60);
  if (term) q = q.or(`display_name.ilike.%${term}%,username.ilike.%${term}%`);
  const { data: profiles, count, error } = await q;
  if (error) throw new Error(error.message);
  const ids = (profiles ?? []).map((p) => p.id);
  const { data: wallets, error: wErr } = ids.length
    ? await supabaseAdmin
        .from("coin_wallets")
        .select("user_id, balance, lifetime_earned, lifetime_spent")
        .in("user_id", ids)
    : { data: [], error: null };
  if (wErr) throw new Error(wErr.message);
  const byId = new Map((wallets ?? []).map((w) => [w.user_id, w]));
  return {
    pageSize: PAGE,
    count: count ?? 0,
    rows: (profiles ?? []).map((p) => {
      const w = byId.get(p.id) ?? EMPTY_WALLET;
      return {
        ...p,
        balance: Number(w.balance),
        lifetime_earned: Number(w.lifetime_earned),
        lifetime_spent: Number(w.lifetime_spent),
      };
    }),
  };
}

const TX_PAGE = 50;

export async function readTransactions(input: {
  userId?: string | undefined;
  kind?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  page: number;
}) {
  let q = supabaseAdmin
    .from("coin_transactions")
    .select("*", { count: "exact" })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(input.page * TX_PAGE, input.page * TX_PAGE + TX_PAGE - 1);
  if (input.userId) q = q.eq("user_id", input.userId);
  if (input.kind) q = q.eq("kind", input.kind);
  if (input.from) q = q.gte("created_at", `${input.from}T00:00:00Z`);
  if (input.to) q = q.lte("created_at", `${input.to}T23:59:59.999Z`);
  const { data: rows, count, error } = await q;
  if (error) throw new Error(error.message);

  const ids = Array.from(
    new Set([
      ...(rows ?? []).flatMap((r) => (r.created_by ? [r.user_id, r.created_by] : [r.user_id])),
      ...(input.userId ? [input.userId] : []),
    ]),
  );
  const { data: profiles, error: pErr } = ids.length
    ? await supabaseAdmin.from("profiles").select("id, display_name, username").in("id", ids)
    : { data: [], error: null };
  if (pErr) throw new Error(pErr.message);
  const names = new Map((profiles ?? []).map((p) => [p.id, p.display_name || p.username || null]));
  return {
    pageSize: TX_PAGE,
    count: count ?? 0,
    filteredMember: input.userId ? (names.get(input.userId) ?? null) : null,
    rows: (rows ?? []).map((r) => ({
      id: r.id,
      user_id: r.user_id,
      member: names.get(r.user_id) ?? null,
      amount: Number(r.amount),
      balance_after: Number(r.balance_after),
      kind: r.kind,
      reason: r.reason,
      created_by: r.created_by,
      admin: r.created_by ? (names.get(r.created_by) ?? null) : null,
      created_at: r.created_at,
    })),
  };
}

/** The balance, the ledger row and the audit log entry are written together by the database. */
export async function adjustCoins(adminId: string, input: { userId: string; amount: number; reason: string }) {
  const { data, error } = await supabaseAdmin.rpc("coin_admin_adjust", {
    _admin_id: adminId,
    _user_id: input.userId,
    _amount: input.amount,
    _reason: input.reason,
  });
  if (error) throw new Error(error.message);
  const tx = Array.isArray(data) ? data[0] : data;
  if (!tx) throw new Error("The adjustment was not recorded");
  return { transactionId: tx.id as string, balanceAfter: Number(tx.balance_after) };
}

// ---------------- Member activity: referrals, gifts, boosts ----------------

const ACTIVITY_PAGE = 30;

async function memberNames(ids: string[]) {
  const unique = Array.from(new Set(ids));
  if (!unique.length) return new Map<string, string | null>();
  const { data, error } = await supabaseAdmin.from("profiles").select("id, display_name, username").in("id", unique);
  if (error) throw new Error(error.message);
  return new Map((data ?? []).map((p) => [p.id, p.display_name || p.username || null]));
}

export async function readCoinActivity(input: { list: "referrals" | "gifts" | "boosts"; page: number }) {
  const from = input.page * ACTIVITY_PAGE;
  const to = from + ACTIVITY_PAGE - 1;

  if (input.list === "referrals") {
    const { data, count, error } = await supabaseAdmin
      .from("coin_referrals")
      .select("*", { count: "exact" })
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to);
    if (error) throw new Error(error.message);
    const names = await memberNames((data ?? []).flatMap((r) => [r.referrer_id, r.referred_id]));
    return {
      list: "referrals" as const,
      pageSize: ACTIVITY_PAGE,
      count: count ?? 0,
      rows: (data ?? []).map((r) => ({
        id: r.id,
        referrer: names.get(r.referrer_id) ?? null,
        referred: names.get(r.referred_id) ?? null,
        status: r.status,
        note: r.note,
        created_at: r.created_at,
      })),
    };
  }

  if (input.list === "gifts") {
    const { data, count, error } = await supabaseAdmin
      .from("coin_gifts")
      .select("*", { count: "exact" })
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to);
    if (error) throw new Error(error.message);
    const names = await memberNames((data ?? []).flatMap((g) => [g.sender_id, g.recipient_id]));
    return {
      list: "gifts" as const,
      pageSize: ACTIVITY_PAGE,
      count: count ?? 0,
      rows: (data ?? []).map((g) => ({
        id: g.id,
        sender: names.get(g.sender_id) ?? null,
        recipient: names.get(g.recipient_id) ?? null,
        item: `${g.icon ? `${g.icon} ` : ""}${g.item_name}`,
        cost: g.cost,
        created_at: g.created_at,
      })),
    };
  }

  const { data, count, error } = await supabaseAdmin
    .from("coin_entitlements")
    .select("*", { count: "exact" })
    .order("created_at", { ascending: false })
    .order("id")
    .range(from, to);
  if (error) throw new Error(error.message);
  const names = await memberNames((data ?? []).map((e) => e.user_id));
  const now = Date.now();
  return {
    list: "boosts" as const,
    pageSize: ACTIVITY_PAGE,
    count: count ?? 0,
    rows: (data ?? []).map((e) => ({
      id: e.id,
      member: names.get(e.user_id) ?? null,
      item: e.item_name,
      effect: e.effect,
      cost: e.cost,
      starts_at: e.starts_at,
      ends_at: e.ends_at,
      state: e.cancelled_at
        ? ("cancelled" as const)
        : new Date(e.ends_at).getTime() <= now
          ? ("ended" as const)
          : new Date(e.starts_at).getTime() > now
            ? ("upcoming" as const)
            : ("active" as const),
    })),
  };
}

/** The status change and the audit log entry are written together by the database. */
export async function rejectReferral(adminId: string, input: { id: string; reason: string }) {
  const { error } = await supabaseAdmin.rpc("coin_admin_reject_referral", {
    _admin_id: adminId,
    _referral_id: input.id,
    _note: input.reason,
  });
  if (error) throw new Error(error.message);
}

/** Ends a boost or badge early; coins are returned only by a separate admin adjustment. */
export async function cancelEntitlement(adminId: string, input: { id: string; reason: string }) {
  const { error } = await supabaseAdmin.rpc("coin_admin_cancel_entitlement", {
    _admin_id: adminId,
    _entitlement_id: input.id,
    _reason: input.reason,
  });
  if (error) throw new Error(error.message);
}
