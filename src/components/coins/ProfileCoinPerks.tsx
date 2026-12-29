import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Crown, Gift, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/hooks/use-auth";
import { canAfford, formatCoins } from "@/lib/coin-rules";
import { fetchCoinOverview, fetchCoinPerks, fetchProfileGifts, sendCoinGift, type CoinItem } from "@/lib/coins-member";

/** Small VIP mark shown next to a member's name while their badge is active. */
export function VipBadge({ userId }: { userId: string }) {
  const { user } = useAuth();
  const [vip, setVip] = useState(false);
  useEffect(() => {
    let alive = true;
    void fetchCoinPerks(user?.id).then((perks) => {
      if (alive) setVip(perks.some((perk) => perk.user_id === userId && perk.effect === "vip_badge"));
    });
    return () => {
      alive = false;
    };
  }, [userId, user?.id]);
  if (!vip) return null;
  return (
    <span
      data-testid="vip-badge"
      title="VIP member"
      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-amber-950"
    >
      <Crown className="h-3 w-3" aria-hidden /> VIP
    </span>
  );
}

/**
 * Gifts a member has received and, on someone else's profile, the button to
 * send one. Renders nothing while VIP Coins are off for the viewer, so the
 * profile looks exactly as before.
 */
export function ProfileCoinPerks({ userId, displayName }: { userId: string; displayName: string }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isSelf = user?.id === userId;
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<CoinItem | null>(null);
  const requestRef = useRef<{ id: string; itemId: string; recipientId: string } | null>(null);

  const overview = useQuery({
    queryKey: ["coins", "overview", user?.id ?? null],
    queryFn: fetchCoinOverview,
    enabled: !!user?.id,
    staleTime: 60_000,
  });
  const active = overview.data?.active === true;
  const gifts = useQuery({
    queryKey: ["coins", "profile-gifts", userId, user?.id ?? null],
    queryFn: () => fetchProfileGifts(userId),
    enabled: active,
    staleTime: 60_000,
  });

  const send = useMutation({
    mutationFn: (input: { item: CoinItem; requestId: string }) => sendCoinGift(userId, input.item.id, input.requestId),
    onSuccess: (_result, input) => {
      requestRef.current = null;
      toast.success(`${input.item.icon ? `${input.item.icon} ` : ""}${input.item.name} sent to ${displayName}.`);
      setChosen(null);
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["coins"] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "The gift was not sent."),
  });

  if (!active || overview.data?.active !== true) return null;
  const balance = overview.data.balance;
  const giftItems = overview.data.items.filter((item) => item.category === "gift");
  const received = gifts.data ?? [];
  if (received.length === 0 && (isSelf || giftItems.length === 0)) return null;

  return (
    <div data-testid="profile-coin-perks" className="mt-4 rounded-2xl border border-amber-300/40 bg-amber-50 p-3">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-amber-900">Gifts received</p>
          {received.length === 0 ? (
            <p className="mt-1 text-sm text-amber-900/70">No gifts yet.</p>
          ) : (
            <ul className="mt-1 flex flex-wrap gap-1.5">
              {received.map((gift) => (
                <li
                  key={gift.item_name}
                  className="rounded-full bg-white px-2.5 py-1 text-sm text-amber-950 shadow-xs"
                >
                  {gift.icon ? `${gift.icon} ` : ""}
                  {gift.item_name} × {formatCoins(gift.total)}
                </li>
              ))}
            </ul>
          )}
        </div>
        {!isSelf && giftItems.length > 0 ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-amber-500 px-3 py-2 text-sm font-semibold text-amber-950 hover:bg-amber-400"
          >
            <Gift className="h-4 w-4" aria-hidden /> Send gift
          </button>
        ) : null}
      </div>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setChosen(null);
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Send a gift to {displayName}</DialogTitle>
            <DialogDescription>
              You have {formatCoins(balance)} coins. A gift is shown on their profile; it cannot be turned into coins or
              cash.
            </DialogDescription>
          </DialogHeader>
          <ul className="grid grid-cols-2 gap-2">
            {giftItems.map((item) => {
              const affordable = canAfford(balance, item.cost);
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    disabled={!affordable || send.isPending}
                    aria-pressed={chosen?.id === item.id}
                    onClick={() => setChosen(item)}
                    className={`w-full rounded-xl border p-3 text-left text-sm disabled:opacity-50 ${
                      chosen?.id === item.id ? "border-amber-500 bg-amber-50" : "border-slate-200"
                    }`}
                  >
                    <span className="block text-2xl" aria-hidden>
                      {item.icon ?? "🎁"}
                    </span>
                    <span className="block truncate font-semibold">{item.name}</span>
                    <span className="block text-xs text-slate-500">{formatCoins(item.cost)} coins</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {giftItems.every((item) => !canAfford(balance, item.cost)) ? (
            <p className="text-sm text-slate-600">
              You do not have enough coins yet.{" "}
              <Link to="/coins" className="font-semibold underline">
                See how to earn coins
              </Link>
            </p>
          ) : null}
          <button
            type="button"
            disabled={!chosen || send.isPending}
            onClick={() => {
              if (!chosen || send.isPending) return;
              const current = requestRef.current;
              const requestId =
                current?.itemId === chosen.id && current.recipientId === userId
                  ? current.id
                  : crypto.randomUUID();
              requestRef.current = { id: requestId, itemId: chosen.id, recipientId: userId };
              send.mutate({ item: chosen, requestId });
            }}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-amber-950 disabled:opacity-50"
          >
            {send.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Gift className="h-4 w-4" aria-hidden />}
            {chosen ? `Send ${chosen.name} for ${formatCoins(chosen.cost)} coins` : "Choose a gift"}
          </button>
        </DialogContent>
      </Dialog>
    </div>
  );
}


/** Member shop for profile frames, covers and decorations. */
export function ProfileDesignShop() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const overview = useQuery({ queryKey: ["coins", "overview", user?.id ?? null], queryFn: fetchCoinOverview, enabled: !!user?.id });
  const designs = useQuery({ queryKey: ["coins", "profile-designs"], queryFn: async () => {
    const { fetchProfileDesigns } = await import("@/lib/coins-member");
    return fetchProfileDesigns();
  }, enabled: !!user?.id });
  const buy = useMutation({
    mutationFn: async (id: string) => {
      const { buyProfileDesign } = await import("@/lib/coins-member");
      return buyProfileDesign(id);
    },
    onSuccess: () => { toast.success("Profile design purchased."); void qc.invalidateQueries({ queryKey: ["coins"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Purchase failed."),
  });
  const activate = useMutation({
    mutationFn: async (id: string) => {
      const { activateProfileDesign } = await import("@/lib/coins-member");
      return activateProfileDesign(id);
    },
    onSuccess: () => { toast.success("Profile design activated."); void qc.invalidateQueries({ queryKey: ["coins"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Activation failed."),
  });
  if (!user || overview.data?.active !== true) return null;
  const labels = { frame: "Frames", cover: "Covers", decoration: "Decorations" } as const;
  const items = designs.data ?? [];
  return (
    <section className="space-y-4 rounded-3xl border border-[#19D66B] bg-[#005A35] p-5 text-white" aria-label="Profile design shop">
      <h2 className="text-lg font-bold">Premium Profile Designs</h2>
      {(["frame", "cover", "decoration"] as const).map((kind) => {
        const rows = items.filter((item) => item.design_type === kind);
        if (!rows.length) return null;
        return <div key={kind} className="space-y-2">
          <h3 className="font-semibold">{labels[kind]}</h3>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {rows.map((item) => <article key={item.id} className="rounded-2xl border border-white/15 bg-[#003D25] p-3">
              <img src={item.preview_url || item.asset_url} alt={item.name} className="mb-2 h-24 w-full rounded-xl object-contain" loading="lazy" />
              <p className="truncate text-sm font-semibold">{item.name}</p>
              <p className="text-xs text-white/70">{item.cost.toLocaleString()} Coins</p>
              {item.active ? <span className="mt-2 block text-xs font-bold text-[#7CFF3B]">Active</span> :
                item.owned ? <button type="button" disabled={activate.isPending} onClick={() => activate.mutate(item.id)} className="mt-2 w-full rounded-full bg-[#7CFF3B] px-3 py-2 text-xs font-bold text-[#003D25]">Use design</button> :
                <button type="button" disabled={buy.isPending || !overview.data?.active || overview.data.balance < item.cost} onClick={() => buy.mutate(item.id)} className="mt-2 w-full rounded-full bg-[#7CFF3B] px-3 py-2 text-xs font-bold text-[#003D25] disabled:opacity-50">Buy</button>}
            </article>)}
          </div>
        </div>;
      })}
      {!designs.isLoading && items.length === 0 ? <p className="text-sm text-white/70">Premium designs are coming soon.</p> : null}
    </section>
  );
}

/** Displays the public cosmetic selection on a member's profile. */
export function ProfileDesignDisplay({ userId }: { userId: string }) {
  const { data } = useQuery({
    queryKey: ["coins", "active-profile-designs", userId],
    queryFn: async () => {
      const { fetchActiveProfileDesigns } = await import("@/lib/coins-member");
      return fetchActiveProfileDesigns(userId);
    },
    staleTime: 60_000,
  });
  const frame = data?.find((item) => item.design_type === "frame");
  const decoration = data?.find((item) => item.design_type === "decoration");
  if (!frame && !decoration) return null;
  return (
    <>
      {frame ? <img data-testid="profile-design-frame" src={frame.asset_url} alt="" aria-hidden
        className="pointer-events-none absolute -inset-2 z-30 h-[calc(100%+1rem)] w-[calc(100%+1rem)] object-contain" /> : null}
      {decoration ? <img data-testid="profile-design-decoration" src={decoration.asset_url} alt={decoration.name} title={decoration.name}
        className="pointer-events-none absolute -right-2 -top-2 z-30 h-9 w-9 object-contain drop-shadow-md" /> : null}
    </>
  );
}

/** Premium cover image layered over the member's normal cover. */
export function ProfileDesignCover({ userId }: { userId: string }) {
  const { data } = useQuery({
    queryKey: ["coins", "active-profile-designs", userId],
    queryFn: async () => {
      const { fetchActiveProfileDesigns } = await import("@/lib/coins-member");
      return fetchActiveProfileDesigns(userId);
    },
    staleTime: 60_000,
  });
  const cover = data?.find((item) => item.design_type === "cover");
  if (!cover) return null;
  return <img src={cover.asset_url} alt="" aria-hidden className="pointer-events-none absolute inset-0 z-[1] h-full w-full object-cover opacity-50 mix-blend-soft-light" />;
}
