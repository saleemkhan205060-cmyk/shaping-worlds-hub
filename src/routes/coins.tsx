import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowLeft, CalendarCheck, Coins, Copy, Crown, Loader2, Rocket, UserPlus, UserRoundCheck, Gift, ShoppingCart, Star, Trophy, History as HistoryIcon, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { ProfileDesignShop } from "@/components/coins/ProfileCoinPerks";
import {
  canAfford,
  COIN_KIND_LABELS,
  formatCoins,
  referralLink,
  signedCoins,
  timeLeftLabel,
  type CoinKind,
} from "@/lib/coin-rules";
import {
  buyCoinItem,
  claimDailyCoins,
  claimProfileReward,
  clearCoinPerksCache,
  fetchCoinHistory,
  fetchCoinOverview,
  type CoinHistoryRow,
  type CoinItem,
} from "@/lib/coins-member";

export const Route = createFileRoute("/coins")({
  component: CoinsWalletPage,
  head: () => ({
    meta: [
      { title: "VIP Coins — VIP Life" },
      { name: "description", content: "Your VIP Coins balance, rewards and history on VIP Life." },
      { property: "og:title", content: "VIP Coins — VIP Life" },
      { property: "og:description", content: "Your VIP Coins balance, rewards and history on VIP Life." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
});

const SITE = "https://viplifes.com";
const card = "rounded-3xl border border-[#19D66B] bg-[#005A35] p-5 text-white";
const action =
  "inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-[#7CFF3B] px-4 py-2 text-sm font-bold text-[#003D25] disabled:opacity-50";

function errorText(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#003D25] px-4 py-6">
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="relative flex min-h-24 items-center justify-center">
          <Link to="/" aria-label="Back to Home" className="absolute left-0 top-1 flex h-11 w-11 items-center justify-center rounded-full border-2 border-[#19D66B] bg-[#005A35] text-white shadow-lg"><ArrowLeft className="h-6 w-6" /></Link>
          <div className="text-center"><h1 className="flex items-center justify-center gap-2 text-3xl font-black tracking-tight text-white"><Crown className="h-9 w-9 fill-amber-300 text-amber-400" aria-hidden /> <span>VIP <span className="text-amber-300">Life</span></span></h1><div className="mt-1 flex items-center justify-center gap-3 text-xl font-bold text-white"><span className="h-px w-12 bg-amber-300" />Coins<span className="h-px w-12 bg-amber-300" /></div></div>
          <button type="button" aria-label="VIP Coins information" title="VIP Coins are virtual and cannot be withdrawn or transferred" className="absolute right-0 top-1 flex h-11 w-11 items-center justify-center rounded-full border-2 border-[#19D66B] bg-[#005A35] text-white text-2xl font-bold">?</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function CoinsWalletPage() {
  const { user, loading } = useAuth();
  const queryClient = useQueryClient();
  const overview = useQuery({
    queryKey: ["coins", "overview", user?.id ?? null],
    queryFn: fetchCoinOverview,
    enabled: !!user?.id,
  });
  const refresh = () => {
    clearCoinPerksCache();
    return queryClient.invalidateQueries({ queryKey: ["coins"] });
  };

  const daily = useMutation({
    mutationFn: claimDailyCoins,
    onSuccess: (result) => {
      toast.success(`You collected ${formatCoins(result.amount)} coins.`);
      return refresh();
    },
    onError: (error) => {
      toast.error(errorText(error));
      return refresh();
    },
  });
  const profileReward = useMutation({
    mutationFn: claimProfileReward,
    onSuccess: () => {
      toast.success("Profile reward collected.");
      return refresh();
    },
    onError: (error) => toast.error(errorText(error)),
  });

  if (loading || (user && overview.isLoading)) {
    return (
      <Shell>
        <p className="py-10 text-center text-white/70">Loading…</p>
      </Shell>
    );
  }
  if (!user) {
    return (
      <Shell>
        <div className={card}>
          <p>Sign in to see your VIP Coins.</p>
          <Link to="/auth" className={`${action} mt-4`}>
            Sign in
          </Link>
        </div>
      </Shell>
    );
  }
  if (overview.error) {
    return (
      <Shell>
        <div className={card}>
          <p>Your VIP Coins could not be loaded: {errorText(overview.error)}</p>
          <button type="button" className={`${action} mt-4`} onClick={() => void overview.refetch()}>
            Try again
          </button>
        </div>
      </Shell>
    );
  }
  const data = overview.data;
  if (!data || !data.active) {
    return (
      <Shell>
        <WalletBalances total={0} free={0} purchased={0} />
        <section className={`${card} space-y-2`} aria-label="Wallet status">
          <h2 className="text-lg font-bold">VIP Coins</h2>
          <p className="text-sm text-white/70">Coins earning and spending are not active yet. Your wallet will update when the system is enabled.</p>
        </section>
        <ProfileDesignShop />
        <History userId={user.id} />
      </Shell>
    );
  }

  const link = referralLink(SITE, data.referral_code);
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Invite link copied.");
    } catch {
      toast.error("Could not copy. Press and hold the link to copy it.");
    }
  };
  const shopItems = data.items.filter((item) => item.category !== "gift");

  return (
    <Shell>
      {data.test_mode ? (
        <p data-testid="coins-test-mode" className="rounded-2xl bg-amber-300 px-4 py-2 text-sm font-semibold text-amber-950">
          Test mode: only admins can see and use VIP Coins right now.
        </p>
      ) : null}

      <WalletBalances total={data.balance} free={data.free_balance} purchased={data.purchased_balance} />
      <div className="grid grid-cols-2 gap-3">
        <a href="#earn-coins" className="flex min-h-28 items-center justify-between rounded-3xl border-2 border-[#19D66B] bg-gradient-to-br from-[#19D66B] to-[#005A35] p-4 text-white shadow-lg"><span><Gift className="mb-2 h-8 w-8 text-amber-300" /><strong className="block text-lg">Earn Coins</strong><small className="text-white/80">Daily Rewards · Referrals</small></span><ChevronRight className="h-6 w-6 shrink-0" /></a>
        <a href="#spend-coins" className="flex min-h-28 items-center justify-between rounded-3xl border-2 border-amber-300 bg-gradient-to-br from-amber-200 to-amber-500 p-4 text-[#332300] shadow-lg"><span><Star className="mb-2 h-8 w-8 fill-amber-700 text-amber-900" /><strong className="block text-lg">Spend Coins</strong><small>Gifts & Premium perks</small></span><ChevronRight className="h-6 w-6 shrink-0" /></a>
      </div>
      <section className={card} aria-label="Transaction History preview"><div className="mb-2 flex items-center justify-between"><h2 className="flex items-center gap-2 text-lg font-bold"><HistoryIcon className="h-6 w-6" />Transaction History</h2><a href="#transaction-history" className="flex items-center gap-1 font-semibold text-amber-300">View All <ChevronRight className="h-5 w-5" /></a></div><p className="text-sm text-white/65">Your latest coin activity appears in Transaction History below.</p></section>
      <section className="flex items-center gap-4 rounded-3xl border-2 border-amber-300 bg-gradient-to-r from-[#005A35] to-[#003D25] p-4 text-white shadow-lg" aria-label="VIP Rewards"><Trophy className="h-14 w-14 shrink-0 fill-amber-300 text-amber-300" /><div className="min-w-0 flex-1"><h2 className="text-xl font-extrabold text-amber-300">VIP Rewards</h2><p className="text-sm text-white/80">Special rewards and premium profile designs</p></div><a href="#profile-design-shop" className="shrink-0 rounded-full bg-gradient-to-b from-yellow-200 to-amber-400 px-4 py-2 font-bold text-[#332300]">Explore</a></section>
      <ProfileDesignShop />
      <section className={card} aria-label="Lifetime totals">
        <p className="text-sm text-white/70">Lifetime earned {formatCoins(data.lifetime_earned)} · Lifetime spent {formatCoins(data.lifetime_spent)}</p>
        <p className="mt-2 text-xs text-white/60">VIP Coins are virtual. They cannot be exchanged for cash, withdrawn or sent to another member.</p>
      </section>

      <section className={`${card} space-y-3`} aria-label="Free Coins">
        <h2 className="text-lg font-bold">Free Coins</h2>
        <p className="text-sm text-white/70">
          Collect free Coins through daily rewards, eligible profile rewards and friend referrals. Your rewards are added to your wallet balance.
        </p>
        <p className="text-xs text-white/50">See the Free Coins filter in Transaction History to review these credits.</p>
      </section>

      <section className={`${card} space-y-3`} aria-label="Purchased Coins">
        <h2 className="text-lg font-bold">Purchased Coins</h2>
        <p className="text-sm text-white/70">
          Buy Coins with Google Play. Purchases are not available yet while secure billing and purchase verification are being completed.
        </p>
        <button type="button" className={action} disabled aria-disabled="true">
          Buy Coins — Coming soon
        </button>
        <p className="text-xs text-white/50">Purchased Coins will appear in your wallet and transaction history after Google Play Billing is enabled.</p>
      </section>

      <section className={`${card} space-y-4`} id="earn-coins" aria-label="Earn coins">
        <h2 className="text-lg font-bold">Earn coins</h2>

        {data.daily_coins > 0 ? (
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <div className="min-w-0">
              <p className="flex items-center gap-2 font-semibold">
                <CalendarCheck className="h-5 w-5 shrink-0 text-[#7CFF3B]" aria-hidden /> Daily reward
              </p>
              <p className="text-sm text-white/70">
                {data.daily_available
                  ? `${formatCoins(data.daily_coins)} coins, once a day.`
                  : "Collected today. Come back tomorrow."}
              </p>
            </div>
            <button
              type="button"
              className={action}
              disabled={!data.daily_available || daily.isPending}
              onClick={() => daily.mutate()}
            >
              {daily.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              {data.daily_available ? "Collect" : "Collected"}
            </button>
          </div>
        ) : null}

        {data.profile_reward_coins > 0 && data.profile_reward_available ? (
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <div className="min-w-0">
              <p className="flex items-center gap-2 font-semibold">
                <UserRoundCheck className="h-5 w-5 shrink-0 text-[#7CFF3B]" aria-hidden /> Complete your profile
              </p>
              <p className="text-sm text-white/70">
                {data.profile_complete
                  ? `${formatCoins(data.profile_reward_coins)} coins, one time.`
                  : `${formatCoins(data.profile_reward_coins)} coins after you add your Age, Gender, Country and a photo.`}
              </p>
            </div>
            {data.profile_complete ? (
              <button
                type="button"
                className={action}
                disabled={profileReward.isPending}
                onClick={() => profileReward.mutate()}
              >
                Collect
              </button>
            ) : (
              <Link to="/account-edit" className={action}>
                Edit profile
              </Link>
            )}
          </div>
        ) : null}

        {data.referral_coins > 0 ? (
          <div>
            <p className="flex items-center gap-2 font-semibold">
              <UserPlus className="h-5 w-5 shrink-0 text-[#7CFF3B]" aria-hidden /> Invite a friend
            </p>
            <p className="text-sm text-white/70">
              {formatCoins(data.referral_coins)} coins when a friend joins with your link, confirms their email and adds
              their Age, Gender, Country and a photo.
            </p>
            <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
              <p data-testid="coins-invite-link" className="truncate rounded-xl bg-[#003D25] px-3 py-2 text-sm">
                {link}
              </p>
              <button type="button" className={action} onClick={() => void copyLink()}>
                <Copy className="h-4 w-4" aria-hidden /> Copy
              </button>
            </div>
            <p className="mt-2 text-xs text-white/60">
              Rewarded: {formatCoins(data.referrals_rewarded)} · Waiting: {formatCoins(data.referrals_pending)}
            </p>
          </div>
        ) : null}

        {data.daily_coins === 0 && data.referral_coins === 0 && !(data.profile_reward_coins > 0 && data.profile_reward_available) ? (
          <p className="text-sm text-white/70">There are no rewards to collect right now.</p>
        ) : null}
      </section>

      {shopItems.length > 0 ? (
        <section className={`${card} space-y-3`} id="spend-coins" aria-label="Use coins">
          <h2 className="text-lg font-bold">Use coins</h2>
          <ul className="space-y-3">
            {shopItems.map((item) => (
              <ShopRow
                key={item.id}
                item={item}
                balance={data.balance}
                activeUntil={data.entitlements.find((entry) => entry.effect === item.effect)?.ends_at ?? null}
                needsMarriageProfile={item.effect === "marriage_boost" && !data.has_approved_marriage_profile}
                onDone={refresh}
              />
            ))}
          </ul>
          <p className="text-xs text-white/60">To send a gift, open a member's profile and choose Send gift.</p>
        </section>
      ) : null}

      <History userId={user.id} />
    </Shell>
  );
}

function WalletBalances({ total, free, purchased }: { total: number; free: number; purchased: number }) {
  const balances = [
    { label: "Total Coins Balance", value: total, testId: "coins-balance" },
    { label: "Free Coins Balance", value: free },
    { label: "Purchased Coins Balance", value: purchased },
  ];
  return (
    <div className="space-y-3" aria-label="Wallet balances">
      <section className="relative overflow-hidden rounded-[2rem] border-2 border-amber-300 bg-gradient-to-r from-[#003D25] via-[#005A35] to-[#003D25] p-6 text-white shadow-[0_0_24px_rgba(124,255,59,0.18)]">
        <div className="absolute -right-6 -top-8 opacity-15"><Coins className="h-40 w-40 text-amber-300" /></div>
        <div className="relative flex items-center gap-4"><div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-full bg-[#003D25]/80 text-amber-300"><Coins className="h-16 w-16" /></div><div className="min-w-0"><p className="flex items-center gap-2 text-lg font-bold"><Coins className="h-6 w-6 text-amber-300" />Total Coins</p><p data-testid="coins-balance" className="mt-1 text-4xl font-black leading-tight text-yellow-300 sm:text-5xl">{formatCoins(total)} Coins</p></div></div>
      </section>
      <div className="grid grid-cols-2 gap-3">
        <section className="flex min-h-28 items-center gap-3 rounded-3xl border-2 border-[#19D66B] bg-[#005A35] p-3 text-white shadow-lg" aria-label="Free Coins Balance"><Gift className="h-11 w-11 shrink-0 text-amber-300" /><div className="min-w-0"><p className="text-sm font-bold sm:text-base">Free Coins</p><p className="text-2xl font-black text-yellow-300">{formatCoins(free)} Coins</p></div></section>
        <section className="flex min-h-28 items-center gap-3 rounded-3xl border-2 border-[#19D66B] bg-[#005A35] p-3 text-white shadow-lg" aria-label="Purchased Coins Balance"><ShoppingCart className="h-11 w-11 shrink-0 text-amber-300" /><div className="min-w-0"><p className="text-sm font-bold sm:text-base">Purchased Coins</p><p className="text-2xl font-black text-yellow-300">{formatCoins(purchased)} Coins</p></div></section>
      </div>
    </div>
  );
}

function ShopRow({
  item,
  balance,
  activeUntil,
  needsMarriageProfile,
  onDone,
}: {
  item: CoinItem;
  balance: number;
  activeUntil: string | null;
  needsMarriageProfile: boolean;
  onDone: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const buy = useMutation({
    mutationFn: () => buyCoinItem(item.id),
    onSuccess: () => {
      toast.success(`${item.name} is now active.`);
      setConfirming(false);
      return onDone();
    },
    onError: (error) => {
      toast.error(errorText(error));
      setConfirming(false);
    },
  });
  const affordable = canAfford(balance, item.cost);
  const Icon = item.effect === "vip_badge" ? Crown : Rocket;
  const explain =
    item.effect === "marriage_boost"
      ? "Your Marriage Profile is listed first."
      : item.effect === "suggested_boost"
        ? "You appear first in Suggested People on Home."
        : "A VIP mark next to your name on your profile.";
  const lasts = item.duration_hours ? (item.duration_hours % 24 === 0 ? `${item.duration_hours / 24} days` : `${item.duration_hours} hours`) : "";

  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
      <div className="min-w-0">
        <p className="flex items-center gap-2 font-semibold">
          <Icon className="h-5 w-5 shrink-0 text-amber-300" aria-hidden />
          <span className="truncate">{item.name}</span>
        </p>
        <p className="text-sm text-white/70">
          {explain} Lasts {lasts}.
        </p>
        {activeUntil ? (
          <p className="text-xs font-semibold text-[#7CFF3B]">Active: {timeLeftLabel(activeUntil, Date.now())} left</p>
        ) : null}
        {needsMarriageProfile ? (
          <p className="text-xs text-amber-200">Needs an approved Marriage Profile.</p>
        ) : !affordable ? (
          <p className="text-xs text-amber-200">You need {formatCoins(item.cost - balance)} more coins.</p>
        ) : null}
      </div>
      <button
        type="button"
        className={action}
        disabled={!affordable || needsMarriageProfile || buy.isPending}
        onClick={() => (confirming ? buy.mutate() : setConfirming(true))}
      >
        {buy.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
        {confirming ? `Confirm ${formatCoins(item.cost)}` : `${formatCoins(item.cost)} coins`}
      </button>
    </li>
  );
}

function History({ userId }: { userId: string }) {
  const [pages, setPages] = useState(1);
  const history = useQuery({
    queryKey: ["coins", "history", userId, pages],
    queryFn: async () => {
      const all: CoinHistoryRow[] = [];
      let more = false;
      for (let page = 0; page < pages; page += 1) {
        const result = await fetchCoinHistory(userId, page);
        all.push(...result.rows);
        more = result.more;
        if (!result.more) break;
      }
      return { rows: all, more };
    },
  });
  const rows = history.data?.rows ?? [];
  const groups = [
    { title: "Earned Coins History", rows: rows.filter((row) => row.amount > 0 && row.kind !== "purchase") },
    { title: "Purchased Coins History", rows: rows.filter((row) => row.kind === "purchase") },
    { title: "Spent Coins History", rows: rows.filter((row) => row.amount < 0 || row.kind === "spend") },
    { title: "Transaction History", rows },
  ] as const;

  return (
    <div id="transaction-history" className="space-y-3 scroll-mt-4" aria-label="Coin histories">
      {groups.map((group, index) => (
        <section key={group.title} className={`${card} space-y-3`} aria-label={group.title}>
          <h2 className="text-lg font-bold">{group.title}</h2>
          {history.isLoading ? (
            <p className="text-sm text-white/70">Loading…</p>
          ) : history.error ? (
            <p className="text-sm text-amber-200">Your history could not be loaded: {errorText(history.error)}</p>
          ) : group.rows.length === 0 ? (
            <p className="text-sm text-white/70">No transactions yet.</p>
          ) : (
            <ul className="divide-y divide-white/10">
              {group.rows.map((row) => (
                <li key={row.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{row.reason}</p>
                    <p className="text-xs text-white/60">
                      {COIN_KIND_LABELS[row.kind as CoinKind] ?? row.kind} · {new Date(row.created_at).toLocaleString()}
                    </p>
                    <p className="truncate text-[11px] text-white/40">ID {row.id}</p>
                  </div>
                  <div className="text-right">
                    <p className={`text-sm font-bold ${row.amount > 0 ? "text-[#7CFF3B]" : "text-amber-200"}`}>
                      {signedCoins(row.amount)}
                    </p>
                    <p className="text-xs text-white/60">Balance {formatCoins(row.balance_after)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {index === 3 && history.data?.more ? (
            <button type="button" className={action} disabled={history.isFetching} onClick={() => setPages((count) => count + 1)}>
              Show more
            </button>
          ) : null}
        </section>
      ))}
    </div>
  );
}
