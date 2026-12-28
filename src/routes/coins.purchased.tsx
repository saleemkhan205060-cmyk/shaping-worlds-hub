import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Coins, Crown, ShoppingCart } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { fetchCoinOverview } from "@/lib/coins-member";
import { formatCoins } from "@/lib/coin-rules";

// @ts-expect-error This file route is registered by the TanStack Vite plugin during build.
export const Route = createFileRoute("/coins/purchased")({
  component: PurchasedCoinDetails,
});

function PurchasedCoinDetails() {
  const { user, loading } = useAuth();
  const overview = useQuery({
    queryKey: ["coins", "overview", user?.id ?? null],
    queryFn: fetchCoinOverview,
    enabled: !!user?.id,
  });

  return (
    <div className="wallet-page">
      <div className="wallet-inner">
        <header className="wallet-header">
          <Link to="/coins" aria-label="Back to Wallet" className="wallet-round-button"><ArrowLeft aria-hidden /></Link>
          <div className="wallet-brand"><h1><Crown aria-hidden /><span>VIP <span>Life</span></span></h1><p><span />Coins<span /></p></div>
          <span className="wallet-round-button" aria-hidden><ShoppingCart /></span>
        </header>
        <section className="wallet-card rounded-3xl p-5 text-wallet-foreground space-y-4">
          <h2 className="text-xl font-bold">Purchased Coins Details</h2>
          {loading || overview.isLoading ? <p>Loading balance…</p> : !user ? (
            <p>Please sign in to view your Purchased Coins.</p>
          ) : overview.error ? (
            <p>Your Purchased Coins could not be loaded. Please return to Wallet and try again.</p>
          ) : !overview.data?.active ? (
            <p>VIP Coins are not active yet. Your Purchased Coins balance will appear here when the wallet is enabled.</p>
          ) : (
            <>
              <div className="rounded-2xl bg-wallet-background p-4">
                <p className="flex items-center gap-2 text-sm text-wallet-foreground/70"><Coins aria-hidden /> Available Purchased Coins</p>
                <strong className="text-4xl font-extrabold" data-testid="purchased-coins-balance-details">{formatCoins(overview.data.purchased_balance)} Coins</strong>
              </div>
              <p className="text-sm text-wallet-foreground/70">This balance shows Coins credited to your account through purchases. Google Play purchases are not available yet, so no new Coins can currently be purchased.</p>
            </>
          )}
          <Link to="/coins" className="inline-flex min-h-11 items-center justify-center rounded-full bg-wallet-positive px-5 py-2 font-bold text-wallet-background">Back to Wallet</Link>
        </section>
      </div>
    </div>
  );
}
