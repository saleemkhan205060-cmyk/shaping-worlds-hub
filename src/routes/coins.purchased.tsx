import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Coins, Crown, ShoppingCart } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { fetchCoinOverview } from "@/lib/coins-member";
import { formatCoins } from "@/lib/coin-rules";

export const Route = createFileRoute("/coins/purchased")({
  component: PurchasedCoinDetails,
});

const playCoinPackages = [
  { productId: "vip_coins_100", coins: 100, price: "SAR 3.99" },
  { productId: "vip_coins_250", coins: 250, price: "SAR 8.99" },
  { productId: "vip_coins_500", coins: 500, price: "SAR 16.99" },
  { productId: "vip_coins_1000", coins: 1_000, price: "SAR 29.99" },
  { productId: "vip_coins_2500", coins: 2_500, price: "SAR 69.99" },
  { productId: "vip_coins_5000", coins: 5_000, price: "SAR 129.99" },
];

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

        <div className="rounded-2xl border border-wallet-positive/20 p-3 space-y-3" aria-label="Buy VIP Coins" data-testid="buy-coins-section">
          <div className="flex items-center gap-2">
            <ShoppingCart aria-hidden className="h-5 w-5 text-wallet-positive" />
            <div>
              <h3 className="font-bold">Buy VIP Coins</h3>
              <p className="text-xs text-wallet-foreground/70">Choose a coin package</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {playCoinPackages.map((item) => (
              <article key={item.productId} className="rounded-xl border border-wallet-positive/20 bg-wallet-background/40 p-2 text-center">
                <div className="mx-auto mb-1 grid h-8 w-8 place-items-center rounded-full bg-wallet-positive/10 text-wallet-positive">
                  <Coins aria-hidden className="h-4 w-4" />
                </div>
                <p className="text-base font-extrabold leading-tight tabular-nums">{formatCoins(item.coins)}</p>
                <p className="text-[11px] leading-tight text-wallet-foreground/70">VIP Coins</p>
                <p className="mt-1 text-sm font-bold">{item.price}</p>
                <button type="button" className="mt-2 inline-flex min-h-8 w-full cursor-not-allowed items-center justify-center rounded-full bg-wallet-positive px-2 py-1 text-xs font-bold text-wallet-background opacity-50" disabled aria-disabled="true">
                  Coming soon
                </button>
              </article>
            ))}
          </div>
          <p className="text-xs text-wallet-foreground/60">
            Google Play purchases are temporarily unavailable. No payment will be taken until billing is fully tested and enabled.
          </p>
        </div>
        </section>


        <Link to="/coins" className="inline-flex min-h-9 w-fit items-center justify-center rounded-full bg-wallet-positive px-4 py-1.5 text-sm font-bold text-wallet-background">Back to Wallet</Link>
      </div>
    </div>
  );
}
