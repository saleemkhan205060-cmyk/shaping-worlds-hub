import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowLeft, Crown, Gift, Loader2, Rocket, Star, ShoppingBag } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { buyCoinItem, clearCoinPerksCache, fetchCoinOverview, type CoinItem } from "@/lib/coins-member";
import { canAfford, formatCoins, timeLeftLabel } from "@/lib/coin-rules";

 // @ts-expect-error This file route is registered by the TanStack Vite plugin during build.
export const Route = createFileRoute("/coins/spend")({
  component: SpendCoinDetails,
});

const card = "wallet-card rounded-3xl p-5 text-wallet-foreground";
const action = "inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-wallet-positive px-4 py-2 text-sm font-bold text-wallet-background disabled:opacity-50";

function SpendCoinDetails() {
  const { user, loading } = useAuth();
  const queryClient = useQueryClient();
  const overview = useQuery({
    queryKey: ["coins", "overview", user?.id ?? null],
    queryFn: fetchCoinOverview,
    enabled: !!user?.id,
  });

  const refresh = async () => {
    clearCoinPerksCache();
    await queryClient.invalidateQueries({ queryKey: ["coins"] });
  };

  const data = overview.data;
  const items = data?.active ? data.items.filter((item) => item.category !== "gift") : [];

  return (
    <div className="wallet-page">
      <div className="wallet-inner">
        <header className="wallet-header">
          <Link to="/coins" aria-label="Back to Wallet" className="wallet-round-button"><ArrowLeft aria-hidden /></Link>
          <div className="wallet-brand"><h1><Crown aria-hidden /><span>VIP <span>Life</span></span></h1><p><span />Coins<span /></p></div>
          <span className="wallet-round-button" aria-hidden><ShoppingBag /></span>
        </header>
        <section className={card + " space-y-4"}>
          <h2 className="text-xl font-bold">Spend Coins</h2>
          <p className="text-sm text-wallet-foreground/70">Use your Free Coins for gifts and premium features.</p>
          {loading || overview.isLoading ? <p>Loading available rewards…</p> : !user ? (
            <div><p>Please sign in to view available items.</p><Link to="/auth" className={action + " mt-3"}>Sign in</Link></div>
          ) : overview.error ? (
            <p>Your available items could not be loaded. Please return to Wallet and try again.</p>
          ) : !data?.active ? (
            <p>VIP Coins are not active yet. Spending options will appear here when the wallet is enabled.</p>
          ) : items.length === 0 ? (
            <p>No premium items are available right now. You can send a gift by opening a member's profile and choosing Send gift.</p>
          ) : (
            <ul className="space-y-4">
              {items.map((item) => (
                <SpendItem
                  key={item.id}
                  item={item}
                  balance={data.balance}
                  activeUntil={data.entitlements.find((entry) => entry.effect === item.effect)?.ends_at ?? null}
                  needsMarriageProfile={item.effect === "marriage_boost" && !data.has_approved_marriage_profile}
                  onDone={refresh}
                />
              ))}
            </ul>
          )}
          <div className="rounded-2xl bg-wallet-background p-4 space-y-2">
            <p className="flex items-center gap-2 font-semibold"><Gift aria-hidden className="h-5 w-5 text-wallet-gold" /> Send Gifts</p>
            <p className="text-sm text-wallet-foreground/70">To send a gift to another member, open their profile and select Send gift.</p>
          </div>
          <Link to="/coins" className={action}>Back to Wallet</Link>
        </section>
      </div>
    </div>
  );
}

function SpendItem({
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
    onSuccess: async () => {
      toast.success(`${item.name} is now active.`);
      setConfirming(false);
      await onDone();
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : "Something went wrong. Please try again.");
      setConfirming(false);
    },
  });
  const affordable = canAfford(balance, item.cost);
  const Icon = item.effect === "vip_badge" ? Crown : item.effect === "marriage_boost" ? Star : Rocket;
  const explain = item.effect === "marriage_boost"
    ? "Your Marriage Profile is listed first."
    : item.effect === "suggested_boost"
      ? "You appear first in Suggested People on Home."
      : "A VIP mark next to your name on your profile.";
  const lasts = item.duration_hours ? (item.duration_hours % 24 === 0 ? `${item.duration_hours / 24} days` : `${item.duration_hours} hours`) : "";

  return (
    <li className="rounded-2xl bg-wallet-background p-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
      <div className="min-w-0">
        <p className="flex items-center gap-2 font-semibold"><Icon className="h-5 w-5 shrink-0 text-wallet-gold" aria-hidden /><span className="truncate">{item.name}</span></p>
        <p className="text-sm text-wallet-foreground/70">{explain} {lasts ? `Lasts ${lasts}.` : ""}</p>
        {activeUntil ? <p className="text-xs font-semibold text-wallet-positive">Active: {timeLeftLabel(activeUntil, Date.now())} left</p> : null}
        {needsMarriageProfile ? <p className="text-xs text-wallet-gold">Needs an approved Marriage Profile.</p> : !affordable ? <p className="text-xs text-wallet-gold">You need {formatCoins(item.cost - balance)} more coins.</p> : null}
      </div>
      <button type="button" className={action} disabled={!affordable || needsMarriageProfile || buy.isPending} onClick={() => (confirming ? buy.mutate() : setConfirming(true))}>
        {buy.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
        {confirming ? `Confirm ${formatCoins(item.cost)}` : `${formatCoins(item.cost)} coins`}
      </button>
    </li>
  );
}
