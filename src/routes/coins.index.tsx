import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Coins, Crown, Loader2, Rocket, Gift, Star, History as HistoryIcon, ChevronRight, Info, UserPlus, Award, ShoppingCart } from "lucide-react";
import { toast } from "sonner";
import walletCoinsArt from "@/assets/vip-wallet-coins.png.asset.json";
import { useAuth } from "@/hooks/use-auth";
import { queryVipCoinPlayProducts, recoverVipCoinPlayPurchases, startVipCoinPurchase } from "@/lib/vip-coins-billing";
import { ProfileDesignShop } from "@/components/coins/ProfileCoinPerks";
import {
  canAfford,
  COIN_KIND_LABELS,
  formatCoins,
  signedCoins,
  timeLeftLabel,
  type CoinKind,
} from "@/lib/coin-rules";
import {
  buyCoinItem,
  clearCoinPerksCache,
  fetchCoinHistory,
  fetchCoinOverview,
  fetchCreatorRewardsOverview,
  type CoinHistoryRow,
  type CoinItem,
} from "@/lib/coins-member";

export const Route = createFileRoute("/coins/")({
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

const card = "wallet-card rounded-3xl p-5 text-wallet-foreground";
const action =
  "inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-wallet-positive px-4 py-2 text-sm font-bold text-wallet-background disabled:opacity-50";

function errorText(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="wallet-page">
      <div className="wallet-inner">
        <header className="wallet-header">
          <Link to="/" aria-label="Back to Home" className="wallet-round-button"><ArrowLeft aria-hidden /></Link>
          <div className="wallet-brand"><h1><Crown aria-hidden /><span>VIP <span>Life</span></span></h1><p><span />Coins<span /></p></div>
          <button type="button" aria-label="VIP Coins information" className="wallet-round-button" onClick={() => toast.info("VIP Coins are virtual and cannot be withdrawn or transferred. Purchases are currently disabled.")}>?</button>
        </header>
        {children}
      </div>
    </div>
  );
}

function CoinsWalletPage() {
  const { user, loading } = useAuth();
  const [openSection, setOpenSection] = useState<"spend" | "designs" | null>(null);
  const queryClient = useQueryClient();

  // Re-check Google Play owned purchases after app restart; server remains authoritative.
  const recoveryUser = useRef<string | null>(null);
  useEffect(() => {
    if (!user?.id || recoveryUser.current === user.id) return;
    recoveryUser.current = user.id;
    void recoverVipCoinPlayPurchases()
      .then((count) => {
        if (count > 0) {
          clearCoinPerksCache();
          return queryClient.invalidateQueries({ queryKey: ["coins"] });
        }
      })
      .catch(() => {
        // Recovery is best-effort; verification and credit remain server-authoritative.
      });
  }, [user?.id, queryClient]);
  const overview = useQuery({
    queryKey: ["coins", "overview", user?.id ?? null],
    queryFn: fetchCoinOverview,
    enabled: !!user?.id,
  });
  const refresh = () => {
    clearCoinPerksCache();
    return queryClient.invalidateQueries({ queryKey: ["coins"] });
  };

  if (loading || (user && overview.isLoading)) {
    return (
      <Shell>
        <p className="py-10 text-center text-wallet-foreground/70">Loading…</p>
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
          <p className="text-sm text-wallet-foreground/70">Coins earning and spending are not active yet. Your wallet will update when the system is enabled.</p>
        </section>
        <BuyCoinsSection />
        <ProfileDesignShop />
        <History userId={user.id} />
      </Shell>
    );
  }

  const shopItems = data.items.filter((item) => item.category !== "gift");

  return (
    <Shell>
      {data.test_mode ? (
        <p data-testid="coins-test-mode" className="rounded-2xl bg-wallet-gold px-4 py-2 text-sm font-semibold text-wallet-ink">
          Test mode: only admins can see and use VIP Coins right now.
        </p>
      ) : null}

      <WalletBalances total={data.balance} free={data.free_balance} purchased={data.purchased_balance} />
      <CreatorRewardsCard userId={user.id} />
      <BuyCoinsSection />
      <div className="wallet-actions">
        <Link to={"/coins/earn" as any} className="wallet-tile wallet-earn" aria-label="Open Earn Coins details"><img src="/coin-designs/gift-gold-art.svg" alt="" width="80" height="80" /><span><strong>Earn Coins</strong><small>Daily Rewards · Referrals</small></span><ChevronRight aria-hidden /></Link>
        <Link to={"/coins/spend" as any} className="wallet-tile wallet-spend" aria-label="Open Spend Coins details"><Star aria-hidden className="wallet-star" /><span><strong>Spend Coins</strong><small>Send Gifts & More</small></span><ChevronRight aria-hidden /></Link>
      </div>
      <History userId={user.id} />
      <section className="wallet-rewards" aria-label="VIP Rewards"><img src="/coin-designs/trophy-gold-art.svg" alt="Gold VIP trophy" width="180" height="180" /><div><h2>VIP Rewards</h2><p>Special Rewards & Offers</p></div><button type="button" aria-expanded={openSection === "designs"} aria-controls="profile-design-shop" onClick={() => setOpenSection(openSection === "designs" ? null : "designs")}>Explore <ChevronRight aria-hidden /></button></section>
      <section className="wallet-information" aria-label="VIP Coins information"><Info aria-hidden /><p>VIP Coins can be used in the app for gifts and premium features.</p></section>
      <div id="profile-design-shop" hidden={openSection !== "designs"}><ProfileDesignShop /></div>



    </Shell>
  );
}



const playCoinPackages = [
  { productId: "vip_coins_100", coins: 100, price: "SAR 3.99" },
  { productId: "vip_coins_250", coins: 250, price: "SAR 8.99" },
  { productId: "vip_coins_500", coins: 500, price: "SAR 16.99" },
  { productId: "vip_coins_1000", coins: 1_000, price: "SAR 29.99" },
  { productId: "vip_coins_2500", coins: 2_500, price: "SAR 69.99" },
  { productId: "vip_coins_5000", coins: 5_000, price: "SAR 129.99" },
];

function BuyCoinsSection() {
  const queryClient = useQueryClient();
  const products = useQuery({
    queryKey: ["vip-play-coin-products"],
    queryFn: () => queryVipCoinPlayProducts(playCoinPackages.map((item) => item.productId)),
    staleTime: 60_000,
    retry: 1,
  });
  const purchase = useMutation({
    mutationFn: (productId: string) => startVipCoinPurchase(productId),
    onSuccess: async () => {
      toast.success("Purchase verified. Updating your VIP Coins balance.");
      await queryClient.invalidateQueries({ queryKey: ["coins"] });
    },
    onError: (error) => toast.error(errorText(error)),
  });
  const productById = new Map((products.data ?? []).map((item) => [item.productId, item]));
  // Keep this UI gate OFF until the full Google Play test-purchase checklist passes.
  const purchasesUiEnabled = false;

  return (
    <section className={`${card} space-y-4`} aria-label="Buy VIP Coins" data-testid="buy-coins-section">
      <div>
        <h2 className="text-lg font-bold">Buy VIP Coins</h2>
        <p className="mt-1 text-sm text-wallet-foreground/70">Choose a coin package. Prices are loaded directly from Google Play.</p>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {playCoinPackages.map((item) => {
          const playProduct = productById.get(item.productId);
          const loadingPrice = products.isLoading;
          const missingProduct = !loadingPrice && !playProduct;
          return (
            <article key={item.productId} className="rounded-2xl border border-wallet-positive/20 bg-wallet-background/40 p-3 text-center">
              <div className="mx-auto mb-2 grid h-10 w-10 place-items-center rounded-full bg-wallet-positive/10 text-wallet-positive">
                <Coins aria-hidden className="h-6 w-6" />
              </div>
              <p className="text-lg font-extrabold tabular-nums">{formatCoins(item.coins)}</p>
              <p className="text-xs text-wallet-foreground/70">VIP Coins</p>
              <p className="mt-2 min-h-6 font-bold">
                {loadingPrice ? "Checking price…" : playProduct?.formattedPrice ?? (missingProduct ? "Unavailable" : "—")}
              </p>
              <button
                type="button"
                className={`${action} mt-3 w-full`}
                disabled={!purchasesUiEnabled || !playProduct || purchase.isPending}
                onClick={() => purchase.mutate(item.productId)}
              >
                {purchase.isPending && purchase.variables === item.productId
                  ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  : null}
                Buy
              </button>
            </article>
          );
        })}
      </div>
      <p className="text-xs text-wallet-foreground/60">
        {products.error
          ? "Google Play prices could not be loaded. Please try again in the Android app."
          : "Purchases are not enabled yet. No payment can be taken until billing tests and activation are approved."}
      </p>
    </section>
  );
}

function CreatorRewardsCard({ userId }: { userId: string }) {
  const rewards = useQuery({
    queryKey: ["creator-rewards", "overview", userId],
    queryFn: fetchCreatorRewardsOverview,
    staleTime: 30_000,
  });

  return (
    <section className="wallet-card rounded-3xl p-5 text-wallet-foreground" aria-label="Creator Rewards" data-testid="creator-rewards">
      <div className="flex items-center gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-wallet-positive/15 text-wallet-positive">
          <Award aria-hidden className="h-6 w-6" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-bold">Creator Rewards</h2>
          <p className="text-xs text-wallet-foreground/70">Rewards from gifts paid with Purchased Coins</p>
        </div>
        <strong className="shrink-0 text-lg" data-testid="creator-rewards-balance">
          {rewards.isLoading ? "…" : rewards.error ? "—" : `${Number(rewards.data?.balance ?? 0).toLocaleString()} pts`}
        </strong>
      </div>
      <p className="mt-3 text-xs text-wallet-foreground/60">
        {rewards.error
          ? "Creator Rewards could not be loaded. Please refresh."
          : `Lifetime earned: ${Number(rewards.data?.lifetime_earned ?? 0).toLocaleString()} points · Cash withdrawal is not available yet.`}
      </p>
    </section>
  );
}

function WalletBalances({ total, free, purchased }: { total: number; free: number; purchased: number }) {
  return (
    <div className="wallet-balances" aria-label="Wallet balances">
      <Link to="/coins/balance" className="wallet-total wallet-balance-link" aria-label="Open Total Coins balance details">
        <img src={walletCoinsArt.url} alt="Gold coin stacks with a crown" width="1472" height="1104" fetchPriority="high" />
        <div><p><Coins aria-hidden />Total Coins</p><strong data-testid="coins-balance">{formatCoins(total)} Coins</strong></div>
      </Link>
      <div className="wallet-split">
        <Link to="/coins/free" className="wallet-balance-detail-link" aria-label="Open Free Coins details"><section aria-label="Free Coins Balance"><img src="/coin-designs/gift-gold-art.svg" alt="" width="100" height="100" /><div><p>Free Coins <Info aria-hidden /></p><strong>{formatCoins(free)} Coins</strong></div><ChevronRight aria-hidden /></section></Link>
        <Link to="/coins/purchased" className="wallet-balance-detail-link" aria-label="Open Purchased Coins details"><section aria-label="Purchased Coins Balance"><img src="/coin-designs/cart-gold-art.svg" alt="" width="100" height="100" /><div><p>Purchased Coins <Info aria-hidden /></p><strong>{formatCoins(purchased)} Coins</strong></div><ChevronRight aria-hidden /></section></Link>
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
          <Icon className="h-5 w-5 shrink-0 text-wallet-gold" aria-hidden />
          <span className="truncate">{item.name}</span>
        </p>
        <p className="text-sm text-wallet-foreground/70">
          {explain} Lasts {lasts}.
        </p>
        {activeUntil ? (
          <p className="text-xs font-semibold text-wallet-positive">Active: {timeLeftLabel(activeUntil, Date.now())} left</p>
        ) : null}
        {needsMarriageProfile ? (
          <p className="text-xs text-wallet-gold">Needs an approved Marriage Profile.</p>
        ) : !affordable ? (
          <p className="text-xs text-wallet-gold">You need {formatCoins(item.cost - balance)} more coins.</p>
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
  const visibleRows = showAll ? rows : rows.slice(0, 3);

  return (
    <section id="transaction-history" className="wallet-history scroll-mt-4" aria-label="Transaction History">
      <div className="wallet-history-heading">
        <h2 className="wallet-history-title"><HistoryIcon className="h-6 w-6" />Transaction History</h2>
        {rows.length > 0 ? (
          <button type="button" className="wallet-history-toggle" onClick={() => setShowAll((value) => !value)}>
            {showAll ? "Show Less" : "View All"} <ChevronRight className="h-5 w-5" />
          </button>
        ) : null}
      </div>
      {history.isLoading ? (
        <p className="text-sm text-wallet-foreground/70">Loading…</p>
      ) : history.error ? (
        <p className="text-sm text-wallet-gold">Your history could not be loaded: {errorText(history.error)}</p>
      ) : visibleRows.length === 0 ? (
        <p className="text-sm text-wallet-foreground/70">No transactions yet.</p>
      ) : (
        <ul className="wallet-history-list">
          {visibleRows.map((row) => (
            <li key={row.id} className="wallet-history-row">
              {row.amount < 0 ? <Gift aria-hidden className="wallet-history-gift" /> : row.kind === "referral" ? <UserPlus aria-hidden className="wallet-history-referral" /> : <img src="/coin-designs/gift-gold-art.svg" alt="" width="64" height="64" />}
              <div className="min-w-0">
                <p className="wallet-history-reason">{row.reason}</p>
                <p className="text-xs text-wallet-foreground/60">
                  {showAll ? `${COIN_KIND_LABELS[row.kind as CoinKind] ?? row.kind} · ` : ""}{new Date(row.created_at).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}
                </p>
                {showAll ? <p className="truncate text-[11px] text-wallet-foreground/40">ID {row.id}</p> : null}
              </div>
              <div className="text-right">
                <p className={`wallet-history-amount ${row.amount > 0 ? "text-wallet-positive" : "text-wallet-negative"}`}>
                  {signedCoins(row.amount)} Coins
                </p>
                {showAll ? <p className="text-xs text-wallet-foreground/60">Balance: {formatCoins(row.balance_after)}</p> : null}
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
