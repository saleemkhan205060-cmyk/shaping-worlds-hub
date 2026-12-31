import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Gift, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { AvatarImg } from "@/components/AvatarImg";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { canAfford, formatCoins } from "@/lib/coin-rules";
import { fetchGiftFriends, fetchGiftHistory, sendCoinGift, type CoinItem, type GiftFriend } from "@/lib/coins-member";

const dateLabel = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/**
 * The gift catalogue with its coin prices. Choosing a gift opens the list of
 * members the sender follows; the gift is sent only after a friend is picked
 * and the send button is pressed once.
 */
export function SendGiftsCard({ userId, gifts, balance }: { userId: string; gifts: CoinItem[]; balance: number }) {
  const queryClient = useQueryClient();
  const [gift, setGift] = useState<CoinItem | null>(null);
  const [friend, setFriend] = useState<GiftFriend | null>(null);
  const [search, setSearch] = useState("");
  const requestRef = useRef<{ id: string; giftId: string; recipientId: string } | null>(null);

  const friends = useQuery({
    queryKey: ["coins", "gift-friends", userId],
    queryFn: () => fetchGiftFriends(userId),
    enabled: gift !== null,
    staleTime: 60_000,
  });

  const close = () => {
    setGift(null);
    setFriend(null);
    setSearch("");
  };

  const send = useMutation({
    mutationFn: (input: { gift: CoinItem; friend: GiftFriend; requestId: string }) =>
      sendCoinGift(input.friend.id, input.gift.id, input.requestId),
    onSuccess: (_result, input) => {
      requestRef.current = null;
      toast.success(`${input.gift.icon ? `${input.gift.icon} ` : ""}${input.gift.name} sent to ${input.friend.name}.`);
      close();
      void queryClient.invalidateQueries({ queryKey: ["coins"] });
      void queryClient.invalidateQueries({ queryKey: ["creator-rewards"] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "The gift was not sent."),
  });

  const query = search.trim().toLowerCase();
  const shown = (friends.data ?? []).filter((f) => !query || f.name.toLowerCase().includes(query));

  return (
    <div className="rounded-2xl bg-wallet-background p-4 space-y-3" data-testid="send-gifts">
      <p className="flex items-center gap-2 font-semibold"><Gift aria-hidden className="h-5 w-5 text-wallet-gold" /> Send Gifts</p>
      {gifts.length === 0 ? (
        <p className="text-sm text-wallet-foreground/70">No gifts are available right now.</p>
      ) : (
        <>
          <p className="text-sm text-wallet-foreground/70">Choose a gift, then choose a friend to send it to.</p>
          <ul className="grid grid-cols-2 gap-2">
            {gifts.map((item) => {
              const affordable = canAfford(balance, item.cost);
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    disabled={!affordable}
                    onClick={() => setGift(item)}
                    aria-label={`${item.name}, ${formatCoins(item.cost)} coins`}
                    className="w-full min-w-0 rounded-xl border border-wallet-gold/40 p-3 text-left disabled:opacity-60"
                  >
                    <span className="block text-2xl" aria-hidden>{item.icon ?? "🎁"}</span>
                    <span className="block truncate font-semibold">{item.name}</span>
                    <span className="block text-sm text-wallet-gold">{formatCoins(item.cost)} coins</span>
                    {!affordable ? (
                      <span className="block text-xs text-wallet-foreground/70">Need {formatCoins(item.cost - balance)} more</span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
          {gifts.every((item) => !canAfford(balance, item.cost)) ? (
            <p role="status" className="text-sm text-wallet-gold">
              You do not have enough coins to send a gift yet. You have {formatCoins(balance)} coins.
            </p>
          ) : null}
        </>
      )}

      <Dialog open={gift !== null} onOpenChange={(next) => { if (!next && !send.isPending) close(); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{gift ? `Send ${gift.icon ? `${gift.icon} ` : ""}${gift.name}` : "Send a gift"}</DialogTitle>
            <DialogDescription>
              Choose a friend. This gift costs {gift ? formatCoins(gift.cost) : 0} coins and you have {formatCoins(balance)}.
              The recipient earns Creator Rewards only from the part paid with Purchased Coins. Rewards are points and cannot be withdrawn yet.
            </DialogDescription>
          </DialogHeader>
          {friends.isLoading ? (
            <p className="text-sm text-slate-600">Loading your friends…</p>
          ) : friends.error ? (
            <p className="text-sm text-red-600">Your friends could not be loaded. Please try again.</p>
          ) : (friends.data ?? []).length === 0 ? (
            <p className="text-sm text-slate-600">
              You are not following anyone yet. Follow a member first, or open a member's profile and choose Send gift.
            </p>
          ) : (
            <>
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search friends"
                aria-label="Search friends"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <ul className="max-h-64 space-y-1 overflow-y-auto" aria-label="Friends">
                {shown.map((f) => (
                  <li key={f.id}>
                    <button
                      type="button"
                      disabled={send.isPending}
                      aria-pressed={friend?.id === f.id}
                      onClick={() => setFriend(f)}
                      className={`grid w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-xl border p-2 text-left text-sm ${
                        friend?.id === f.id ? "border-amber-500 bg-amber-50" : "border-slate-200"
                      }`}
                    >
                      <span className="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-slate-200">
                        <AvatarImg src={f.avatar_url} alt="" className="h-full w-full object-cover" />
                      </span>
                      <span className="truncate font-semibold">{f.name}</span>
                    </button>
                  </li>
                ))}
                {shown.length === 0 ? <li className="p-2 text-sm text-slate-600">No friend matches this search.</li> : null}
              </ul>
            </>
          )}
          <button
            type="button"
            disabled={!gift || !friend || send.isPending}
            onClick={() => {
              if (!gift || !friend || send.isPending) return;
              const current = requestRef.current;
              const requestId =
                current?.giftId === gift.id && current.recipientId === friend.id
                  ? current.id
                  : crypto.randomUUID();
              requestRef.current = { id: requestId, giftId: gift.id, recipientId: friend.id };
              send.mutate({ gift, friend, requestId });
            }}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-amber-950 disabled:opacity-50"
          >
            {send.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Gift className="h-4 w-4" aria-hidden />}
            {send.isPending ? "Sending…" : gift && friend ? `Send to ${friend.name} for ${formatCoins(gift.cost)} coins` : "Choose a friend"}
          </button>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Gifts the member sent and received: who, which gift and when. */
export function GiftHistoryCard({ userId }: { userId: string }) {
  const history = useQuery({
    queryKey: ["coins", "gift-history", userId],
    queryFn: () => fetchGiftHistory(userId),
    staleTime: 30_000,
  });
  return (
    <div className="rounded-2xl bg-wallet-background p-4 space-y-3" data-testid="gift-history">
      <p className="font-semibold">Gift History</p>
      {history.isLoading ? (
        <p className="text-sm text-wallet-foreground/70">Loading gift history…</p>
      ) : history.error ? (
        <p className="text-sm text-wallet-gold">Your gift history could not be loaded. Please try again.</p>
      ) : (history.data ?? []).length === 0 ? (
        <p className="text-sm text-wallet-foreground/70">No gifts sent or received yet.</p>
      ) : (
        <ul className="space-y-2">
          {(history.data ?? []).map((entry) => (
            <li key={entry.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 text-sm">
              <span className="text-2xl" aria-hidden>{entry.icon ?? "🎁"}</span>
              <span className="min-w-0">
                <span className="block truncate font-semibold">{entry.item_name}</span>
                <span className="block truncate text-wallet-foreground/70">
                  {entry.direction === "sent" ? "Sent to " : "Received from "}
                  <Link to="/u/$id" params={{ id: entry.other_id }} className="underline">{entry.other_name}</Link>
                </span>
                <span className="block text-xs text-wallet-foreground/60">{dateLabel(entry.created_at)}</span>
              </span>
              <span className={entry.direction === "sent" ? "shrink-0 font-bold text-wallet-negative" : "shrink-0 font-bold text-wallet-positive"}>
                {entry.direction === "sent" ? `−${formatCoins(entry.cost)}` : "Gift"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
