import { useEffect, useMemo, useState } from "react";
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
  { name: "Rose", cost: 5, label: "1 Rose", theme: "border-pink-400 bg-gradient-to-b from-pink-100 via-rose-50 to-white text-rose-700", artwork: "🌹", artClass: "text-7xl sm:text-8xl", button: "bg-rose-600 hover:bg-rose-700" },
  { name: "2 Roses", cost: 10, label: "2 Roses", theme: "border-sky-400 bg-gradient-to-b from-sky-100 via-blue-50 to-white text-blue-700", artwork: "🌹🌹", artClass: "text-5xl sm:text-6xl", button: "bg-blue-600 hover:bg-blue-700" },
  { name: "3 Roses", cost: 15, label: "3 Roses", theme: "border-amber-400 bg-gradient-to-b from-amber-100 via-orange-50 to-white text-amber-700", artwork: "💐", artClass: "text-7xl sm:text-8xl", button: "bg-amber-500 hover:bg-amber-600" },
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

  useEffect(() => {
    if (!open || variant !== "chat") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, busy, variant]);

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
    <>
      <button
        type="button"
        disabled={busy || !items.some((item) => item.name.toLowerCase() === "rose" && item.cost === 5)}
        onClick={() => setOpen(true)}
        className="h-10 shrink-0 rounded-full border-[3px] border-[#19D66B] bg-[#071b12]/80 px-2.5 sm:px-3 flex items-center justify-center gap-1.5 text-white shadow-[0_0_14px_rgba(25,214,107,0.5),inset_0_0_12px_rgba(25,214,107,0.08)] hover:bg-[#0b2a1b] disabled:opacity-50"
        aria-label="Send Rose for 5 Coins"
        title="Rose · 5 Coins"
      >
        <span className="text-[25px] leading-none">🌹</span>
        <span className="flex flex-col items-start leading-[1.05]">
          <span className="text-sm sm:text-base font-extrabold">Rose</span>
          <span className="text-[11px] sm:text-xs font-extrabold text-yellow-300 whitespace-nowrap">5 Coins</span>
        </span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/65 p-3 sm:p-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busy) setOpen(false);
          }}
          role="presentation"
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="rose-gift-title"
            className="relative w-full max-w-5xl max-h-[92dvh] overflow-y-auto rounded-[2rem] border border-white/80 bg-gradient-to-b from-white via-[#fffaff] to-white px-4 py-7 shadow-[0_24px_90px_rgba(0,0,0,0.38)] sm:px-8 sm:py-9"
          >
            <div className="mx-auto mb-3 h-2.5 w-24 rounded-full bg-slate-300/80" />
            <div className="text-center">
              <h2 id="rose-gift-title" className="flex items-center justify-center gap-2 text-3xl font-black tracking-tight text-[#003D25] sm:text-5xl">
                <span aria-hidden="true">🌹</span> Send a Rose
              </h2>
              <p className="mt-2 text-lg font-semibold text-slate-500 sm:text-2xl">Choose your gift</p>
              <div className="mx-auto mt-3 h-px max-w-3xl bg-gradient-to-r from-transparent via-slate-300 to-transparent" />
            </div>

            <div className="mt-7 grid grid-cols-1 gap-4 sm:grid-cols-3 sm:gap-5">
              {giftDefinitions.map((gift) => {
                const available = items.some((item) => item.name.toLowerCase() === gift.name.toLowerCase() && item.cost === gift.cost);
                return (
                  <button
                    key={gift.name}
                    type="button"
                    disabled={busy || !available}
                    onClick={() => void send(gift)}
                    className={`group flex min-h-[245px] flex-col items-center overflow-hidden rounded-[2rem] border-[3px] p-3 shadow-[0_9px_24px_rgba(15,23,42,0.08)] transition duration-200 hover:-translate-y-1 hover:shadow-xl disabled:cursor-not-allowed disabled:opacity-45 sm:min-h-[390px] sm:p-4 ${gift.theme}`}
                  >
                    <div className="flex min-h-[145px] flex-1 items-center justify-center gap-1 drop-shadow-md sm:min-h-[225px]">
                      <span className={gift.artClass} aria-hidden="true">{gift.artwork}</span>
                    </div>
                    <span className={`w-full rounded-full px-2 py-2.5 text-xl font-black text-white shadow-md sm:text-3xl ${gift.button}`}>
                      {gift.label}
                    </span>
                    <span className="mt-3 flex items-center justify-center gap-2 text-xl font-black text-[#32160f] sm:text-2xl">
                      <span className="text-3xl drop-shadow" aria-hidden="true">🪙</span>
                      {gift.cost} Coins
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => setOpen(false)}
              className="mx-auto mt-7 flex min-h-14 w-full max-w-xl items-center justify-center rounded-full bg-gradient-to-r from-[#08c95a] to-[#00b95b] px-6 py-3 text-2xl font-black text-white shadow-[0_8px_20px_rgba(0,185,91,0.25)] transition hover:brightness-105 disabled:opacity-60 sm:mt-8 sm:min-h-20 sm:text-4xl"
            >
              {busy ? "Sending..." : "Cancel"}
            </button>
          </section>
        </div>
      )}
    </>
  );
}
