import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowLeft, CalendarCheck, Coins, Copy, Crown, Loader2, Rocket, UserPlus, UserRoundCheck, Gift, ShoppingCart, Star, Trophy, History as HistoryIcon, ChevronRight, WalletCards, Info } from "lucide-react";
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
          <div className="text-center"><h1 className="flex items-center justify-center gap-2 text-3xl font-black tracking-tight text-white"><Crown className="h-9 w-9 fill-amber-300 text-amber-400" aria-hidden /> <span>VIP <span className="text-amber-300">Life</span></span></h1><div className="mt-1 flex items-center justify-center gap-3 text-xl font-bold text-white"><span className="h-px w-12 bg-amber-300" />Wallet<span className="h-px w-12 bg-amber-300" /></div></div>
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
        <a href="#earn-coins" className="flex min-h-[138px] items-center justify-between rounded-[2rem] border-[3px] border-[#7CFF3B] bg-[radial-gradient(ellipse_at_25%_20%,rgba(124,255,59,0.4),transparent_60%),linear-gradient(135deg,#19D66B,#008A45_58%,#003D25)] p-4 text-white shadow-[0_0_22px_rgba(124,255,59,0.42)]"><span className="min-w-0"><Gift className="mb-2 h-11 w-11 fill-amber-300 text-amber-200 drop-shadow-md" /><strong className="block text-xl font-extrabold">Earn Coins</strong><small className="text-sm text-white">Daily Rewards · Referrals</small></span><ChevronRight className="h-7 w-7 shrink-0" /></a>
        <a href="#spend-coins" className="flex min-h-[138px] items-center justify-between rounded-[2rem] border-[3px] border-yellow-200 bg-[linear-gradient(145deg,#FFF49A,#FFD52E_58%,#F5A900)] p-4 text-[#241900] shadow-[0_0_22px_rgba(247,217,74,0.4)]"><span className="min-w-0"><Star className="mb-2 h-12 w-12 fill-[#5B3900] text-[#5B3900] drop-shadow-md" /><strong className="block text-xl font-extrabold">Spend Coins</strong><small className="text-sm">Send Gifts & More</small></span><ChevronRight className="h-7 w-7 shrink-0" /></a>
      </div>
      <History userId={user.id} />
      <section className="flex min-h-[150px] items-center gap-4 rounded-[2rem] border-[3px] border-[#F7D94A] bg-[radial-gradient(ellipse_at_18%_50%,rgba(247,217,74,0.18),transparent_45%),linear-gradient(110deg,#005A35,#003D25)] p-4 text-white shadow-[0_0_24px_rgba(247,217,74,0.25)]" aria-label="VIP Rewards"><Trophy className="h-20 w-20 shrink-0 fill-amber-300 text-amber-200 drop-shadow-[0_4px_8px_rgba(255,190,0,0.6)]" /><div className="min-w-0 flex-1"><h2 className="text-2xl font-black text-[#FFE72E]">VIP Rewards</h2><p className="text-base text-white">Special Rewards & Offers</p></div><a href="#profile-design-shop" className="shrink-0 rounded-full border-2 border-yellow-100 bg-gradient-to-b from-yellow-100 to-amber-400 px-4 py-3 text-base font-extrabold text-[#332300] shadow-lg">Explore ❯</a></section>
      <ProfileDesignShop />
      <section className="flex items-center gap-3 rounded-[1.5rem] border-[3px] border-[#19D66B] bg-[#003D25]/95 px-4 py-4 text-white shadow-[0_0_16px_rgba(25,214,107,0.2)]" aria-label="VIP Coins information">
        <Info className="h-8 w-8 shrink-0 fill-white text-[#003D25]" />
        <p className="text-base">VIP Coins can be used in the app for gifts and premium features.</p>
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
      <section className="relative isolate overflow-hidden rounded-[2rem] border-[3px] border-[#F7D94A] bg-[radial-gradient(ellipse_at_18%_50%,rgba(25,214,107,0.32),transparent_42%),linear-gradient(115deg,#003D25_0%,#005A35_52%,#003D25_100%)] px-5 py-6 text-white shadow-[0_0_28px_rgba(247,217,74,0.22),inset_0_0_24px_rgba(124,255,59,0.12)] sm:px-7">
        <div className="pointer-events-none absolute -right-10 -top-12 -z-10 h-48 w-48 rounded-full bg-[#7CFF3B]/15 blur-3xl" />
        <div className="relative flex min-h-40 items-center gap-4 sm:gap-7">
          <div className="relative flex h-28 w-28 shrink-0 items-center justify-center rounded-[1.6rem] border-2 border-amber-300/80 bg-gradient-to-br from-amber-200 via-amber-500 to-amber-800 shadow-[0_10px_25px_rgba(0,0,0,0.35)] sm:h-36 sm:w-36">
            <WalletCards className="h-20 w-20 text-[#5A3500] drop-shadow-[0_3px_1px_rgba(255,255,255,0.35)] sm:h-24 sm:w-24" />
            <Crown className="absolute left-1/2 top-1/2 h-10 w-10 -translate-x-1/2 -translate-y-1/2 fill-amber-200 text-amber-100 drop-shadow-md sm:h-12 sm:w-12" />
            <span className="absolute -bottom-2 -right-2 rounded-full border-2 border-amber-200 bg-gradient-to-b from-yellow-200 to-amber-500 p-2 shadow-lg"><Coins className="h-7 w-7 text-amber-900" /></span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="mb-2 flex items-center gap-2 text-base font-extrabold sm:text-2xl"><Coins className="h-8 w-8 shrink-0 fill-amber-300 text-amber-500" />Total Balance</p>
            <p data-testid="coins-balance" className="text-4xl font-black leading-none tracking-tight text-[#FFE72E] drop-shadow-[0_2px_2px_rgba(0,0,0,0.4)] sm:text-6xl">{formatCoins(total)} Coins</p>
          </div>
        </div>
      </section>
      <div className="grid grid-cols-2 gap-3">
        <section className="flex min-h-[150px] items-center gap-3 rounded-[2rem] border-[3px] border-[#19D66B] bg-[linear-gradient(135deg,#005A35,#003D25)] p-4 text-white shadow-[0_0_18px_rgba(25,214,107,0.24)]" aria-label="Free Coins Balance"><Gift className="h-14 w-14 shrink-0 fill-amber-300 text-amber-200 drop-shadow-md" /><div className="min-w-0"><p className="text-base font-extrabold">Free Balance</p><p className="text-3xl font-black text-[#FFE72E]">{formatCoins(free)} Coins</p></div><Info className="h-7 w-7 shrink-0 text-[#7CFF3B]" /></section>
        <section className="flex min-h-[150px] items-center gap-3 rounded-[2rem] border-[3px] border-[#19D66B] bg-[linear-gradient(135deg,#005A35,#003D25)] p-4 text-white shadow-[0_0_18px_rgba(25,214,107,0.24)]" aria-label="Purchased Coins Balance"><ShoppingCart className="h-14 w-14 shrink-0 text-[#FFE72E] drop-shadow-md" /><div className="min-w-0"><p className="text-base font-extrabold">Purchased Balance</p><p className="text-3xl font-black text-[#FFE72E]">{formatCoins(purchased)} Coins</p></div><Info className="h-7 w-7 shrink-0 text-[#7CFF3B]" /></section>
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
  const [showAll, setShowAll] = useState(false);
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
  const visibleRows = showAll ? rows : rows.slice(0, 2);

  return (
    <section id="transaction-history" className={`${card} space-y-3 scroll-mt-4`} aria-label="Transaction History">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-bold"><HistoryIcon className="h-6 w-6" />Transaction History</h2>
        {rows.length > 2 || history.data?.more ? (
          <button type="button" className="flex shrink-0 items-center gap-1 font-semibold text-amber-300" onClick={() => setShowAll((value) => !value)}>
            {showAll ? "Show Less" : "View All"} <ChevronRight className="h-5 w-5" />
          </button>
        ) : null}
      </div>
      {history.isLoading ? (
        <p className="text-sm text-white/70">Loading…</p>
      ) : history.error ? (
        <p className="text-sm text-amber-200">Your history could not be loaded: {errorText(history.error)}</p>
      ) : visibleRows.length === 0 ? (
        <p className="text-sm text-white/70">No transactions yet.</p>
      ) : (
        <ul className="divide-y divide-white/10">
          {visibleRows.map((row) => (
            <li key={row.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3">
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
                <p className="text-xs text-white/60">Balance: {formatCoins(row.balance_after)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {showAll && history.data?.more ? (
        <button type="button" className={action} disabled={history.isFetching} onClick={() => setPages((count) => count + 1)}>
          Show more
        </button>
      ) : null}
    </section>
  );
}
