import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowLeft, CalendarCheck, Coins, Copy, Crown, Gift, Loader2, UserPlus, UserRoundCheck } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { claimDailyCoins, claimProfileReward, clearCoinPerksCache, fetchCoinOverview } from "@/lib/coins-member";
import { formatCoins, referralLink } from "@/lib/coin-rules";

// @ts-expect-error This file route is registered by the TanStack Vite plugin during build.
export const Route = createFileRoute("/coins/earn")({
  component: EarnCoinDetails,
});

const card = "wallet-card rounded-3xl p-5 text-wallet-foreground";
const action = "inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-wallet-positive px-4 py-2 text-sm font-bold text-wallet-background disabled:opacity-50";

function EarnCoinDetails() {
  const { user, loading } = useAuth();
  const queryClient = useQueryClient();
  const [copying, setCopying] = useState(false);
  const overview = useQuery({
    queryKey: ["coins", "overview", user?.id ?? null],
    queryFn: fetchCoinOverview,
    enabled: !!user?.id,
  });
  const refresh = async () => {
    clearCoinPerksCache();
    await queryClient.invalidateQueries({ queryKey: ["coins"] });
  };
  const daily = useMutation({
    mutationFn: claimDailyCoins,
    onSuccess: async (result) => {
      toast.success(`You collected ${formatCoins(result.amount)} coins.`);
      await refresh();
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Something went wrong. Please try again."),
  });
  const profileReward = useMutation({
    mutationFn: claimProfileReward,
    onSuccess: async () => {
      toast.success("Profile reward collected.");
      await refresh();
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Something went wrong. Please try again."),
  });

  const data = overview.data;
  const inviteLink = data && data.active ? referralLink("https://viplifes.com", data.referral_code) : "";
  const copyLink = async () => {
    setCopying(true);
    try {
      await navigator.clipboard.writeText(inviteLink);
      toast.success("Invite link copied.");
    } catch {
      toast.error("Could not copy. Press and hold the link to copy it.");
    } finally {
      setCopying(false);
    }
  };

  return (
    <div className="wallet-page">
      <div className="wallet-inner">
        <header className="wallet-header">
          <Link to="/coins" aria-label="Back to Wallet" className="wallet-round-button"><ArrowLeft aria-hidden /></Link>
          <div className="wallet-brand"><h1><Crown aria-hidden /><span>VIP <span>Life</span></span></h1><p><span />Coins<span /></p></div>
          <span className="wallet-round-button" aria-hidden><Gift /></span>
        </header>
        <section className={card}>
          <h2 className="text-xl font-bold">Earn Coins</h2>
          <p className="text-sm text-wallet-foreground/70">Collect rewards and invite friends to earn Free Coins.</p>
          {loading || overview.isLoading ? <p>Loading rewards…</p> : !user ? (
            <div><p>Please sign in to view and collect rewards.</p><Link to="/auth" className={action + " mt-3"}>Sign in</Link></div>
          ) : overview.error ? (
            <p>Your rewards could not be loaded. Please return to Wallet and try again.</p>
          ) : !data?.active ? (
            <p>VIP Coins are not active yet. Available rewards will appear here when the wallet is enabled.</p>
          ) : (
            <div className="space-y-5">
              <div className="rounded-2xl bg-wallet-background p-4 space-y-3">
                <div>
                  <p className="flex items-center gap-2 font-semibold"><CalendarCheck className="h-5 w-5 text-wallet-positive" aria-hidden /> Daily reward</p>
                  <p className="text-sm text-wallet-foreground/70">{data.daily_coins > 0 ? (data.daily_available ? `${formatCoins(data.daily_coins)} coins, once a day.` : "Collected today. Come back tomorrow.") : "Daily rewards are not available right now."}</p>
                </div>
                {data.daily_coins > 0 ? <button type="button" className={action} disabled={!data.daily_available || daily.isPending} onClick={() => daily.mutate()}>{daily.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}{data.daily_available ? "Collect" : "Collected"}</button> : null}
              </div>
              {data.profile_reward_coins > 0 ? <div className="rounded-2xl bg-wallet-background p-4 space-y-3">
                <div>
                  <p className="flex items-center gap-2 font-semibold"><UserRoundCheck className="h-5 w-5 text-wallet-positive" aria-hidden /> Complete your profile</p>
                  <p className="text-sm text-wallet-foreground/70">{data.profile_reward_available ? (data.profile_complete ? `${formatCoins(data.profile_reward_coins)} coins, one time.` : `${formatCoins(data.profile_reward_coins)} coins after you add your Age, Gender, Country and a photo.`) : "Your profile reward has already been collected."}</p>
                </div>
                {data.profile_reward_available ? (data.profile_complete ? <button type="button" className={action} disabled={profileReward.isPending} onClick={() => profileReward.mutate()}>{profileReward.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}Collect</button> : <Link to="/account-edit" className={action}>Edit profile</Link>) : null}
              </div> : null}
              {data.referral_coins > 0 ? <div className="rounded-2xl bg-wallet-background p-4 space-y-3">
                <div>
                  <p className="flex items-center gap-2 font-semibold"><UserPlus className="h-5 w-5 text-wallet-positive" aria-hidden /> Invite a friend</p>
                  <p className="text-sm text-wallet-foreground/70">{formatCoins(data.referral_coins)} coins when a friend joins with your link, confirms their email and adds their Age, Gender, Country and a photo.</p>
                </div>
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                  <p className="truncate rounded-xl bg-wallet-background px-3 py-2 text-sm">{inviteLink}</p>
                  <button type="button" className={action} disabled={copying || !inviteLink} onClick={() => void copyLink()}><Copy className="h-4 w-4" aria-hidden />Copy</button>
                </div>
                <p className="text-xs text-wallet-foreground/60">Rewarded: {formatCoins(data.referrals_rewarded)} · Waiting: {formatCoins(data.referrals_pending)}</p>
              </div> : null}
              {data.daily_coins === 0 && data.referral_coins === 0 && !(data.profile_reward_coins > 0 && data.profile_reward_available) ? <p className="text-sm text-wallet-foreground/70">There are no rewards to collect right now.</p> : null}
            </div>
          )}
          <Link to="/coins" className={action + " mt-5"}>Back to Wallet</Link>
        </section>
      </div>
    </div>
  );
}
