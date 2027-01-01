import { useEffect, useMemo, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAuth } from "@/hooks/use-auth";
import { fetchCoinOverview, sendCoinGift, type CoinItem } from "@/lib/coins-member";
import { toast } from "sonner";

type Props = { recipientId: string; variant: "chat" | "photo" };

// All visible photo cards share one catalogue request instead of issuing an RPC per post.
let giftCatalogueRequest: Promise<CoinItem[]> | null = null;
function loadGiftCatalogue(): Promise<CoinItem[]> {
  if (!giftCatalogueRequest) {
    giftCatalogueRequest = fetchCoinOverview()
      .then((overview) => overview.active ? overview.items.filter((item) => item.category === "gift") : [])
      .catch((error) => { giftCatalogueRequest = null; throw error; });
  }
  return giftCatalogueRequest;
}

const giftDefinitions = [
  { name: "Rose", cost: 5, label: "1 Rose", theme: "border-pink-300 bg-pink-50 text-pink-700" },
  { name: "2 Roses", cost: 10, label: "2 Roses", theme: "border-sky-300 bg-sky-50 text-sky-700" },
  { name: "3 Roses", cost: 15, label: "3 Roses", theme: "border-amber-300 bg-amber-50 text-amber-700" },
] as const;

export function RoseGiftAction({ recipientId, variant }: Props) {
  const { user } = useAuth();
  const [items, setItems] = useState<CoinItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    loadGiftCatalogue()
      .then((catalogue) => {
        if (alive) setItems(catalogue);
      })
      .catch(() => {
        if (alive) toast.error("Rose gifts are temporarily unavailable.");
      })
      .finally(() => { if (alive) setLoaded(true); });
    return () => { alive = false; };
  }, []);

  const definitions = useMemo(
    () => variant === "photo"
      ? [{ name: "Photo Rose", cost: 3, label: "Rose", theme: "border-pink-300 bg-pink-50 text-pink-700" }]
      : giftDefinitions,
    [variant],
  );

  const send = async (definition: (typeof definitions)[number]) => {
    if (!user || !recipientId || user.id === recipientId || busy) return;
    const item = items.find((candidate) =>
      candidate.name.toLowerCase() === definition.name.toLowerCase() &&
      candidate.cost === definition.cost
    );
    if (!item) {
      toast.error("Rose gift catalogue is not ready. Please try again later.");
      return;
    }
    setBusy(true);
    try {
      await sendCoinGift(recipientId, item.id, crypto.randomUUID());
      toast.success(definition.cost + " Coins gift sent!");
      setOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not send Rose gift.");
    } finally {
      setBusy(false);
    }
  };

  if (!user || user.id === recipientId || !loaded) return null;

  if (variant === "photo") {
    return (
      <button
        type="button"
        disabled={busy || !items.some((item) => item.name.toLowerCase() === "photo rose" && item.cost === 3)}
        onClick={() => void send(definitions[0])}
        className="flex flex-col items-center gap-0.5 text-white hover:text-pink-200 disabled:opacity-50"
        aria-label="Send Rose for 3 Coins"
        title="Rose · 3 Coins"
      >
        <span className="text-[22px] leading-6">🌹</span>
        <span className="text-[11px] font-semibold">3 Coins</span>
      </button>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={busy || !items.length}
          className="h-9 shrink-0 rounded-full px-2.5 flex items-center justify-center gap-1 text-white hover:bg-white/20 disabled:opacity-50"
          aria-label="Send Rose gift"
          title="Rose gifts"
        >
          <span>🌹</span><span className="text-xs font-semibold">Rose</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-52 p-2 space-y-2">
        <p className="px-1 text-xs font-semibold text-slate-500">Send a Rose gift</p>
        {giftDefinitions.map((gift) => {
          const available = items.some((item) => item.name.toLowerCase() === gift.name.toLowerCase() && item.cost === gift.cost);
          return (
            <button
              key={gift.name}
              type="button"
              disabled={busy || !available}
              onClick={() => void send(gift)}
              className={`w-full rounded-xl border px-3 py-2 text-left flex items-center justify-between font-semibold disabled:opacity-40 ${gift.theme}`}
            >
              <span>🌹 {gift.label}</span>
              <span className="text-xs">{gift.cost} Coins</span>
            </button>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}
