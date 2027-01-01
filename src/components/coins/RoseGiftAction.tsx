import { useEffect, useState } from "react";
import { Heart } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { fetchCoinOverview, sendCoinGift, sendPhotoRose, type CoinItem } from "@/lib/coins-member";
import { toast } from "sonner";
import roseOne from "@/assets/rose-one.png.asset.json";
import roseTwo from "@/assets/rose-two.png.asset.json";
import roseThree from "@/assets/rose-three.png.asset.json";
import roseGiftCoin from "@/assets/rose-gift-coin.png.asset.json";

type Props = { recipientId: string; variant: "chat" | "photo"; postId?: string; count?: number; sent?: boolean; onCountChange?: (next: number) => void };
type GiftDefinition = { name: string; cost: number };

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
  { name: "Rose", cost: 5, label: "Rose", artwork: roseOne, cardClass: "rose-gift-card-one" },
  { name: "2 Roses", cost: 10, label: "Rose", artwork: roseTwo, cardClass: "rose-gift-card-two" },
  { name: "3 Roses", cost: 15, label: "Rose", artwork: roseThree, cardClass: "rose-gift-card-three" },
] as const;
const photoGiftDefinition = { name: "Photo Rose", cost: 3, label: "Rose" } as const;

function CardHearts() {
  return (
    <span className="rose-gift-card-hearts" aria-hidden="true">
      <Heart className="rose-gift-heart rose-gift-heart-one" fill="currentColor" strokeWidth={1.5} />
      <Heart className="rose-gift-heart rose-gift-heart-two" fill="currentColor" strokeWidth={1.5} />
      <Heart className="rose-gift-heart rose-gift-heart-three" fill="currentColor" strokeWidth={1.5} />
    </span>
  );
}

export function RoseGiftAction({ recipientId, variant, postId, count = 0, sent = false, onCountChange }: Props) {
  const { user } = useAuth();
  const [items, setItems] = useState<CoinItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [sentOnThisPost, setSentOnThisPost] = useState(false);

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

  const send = async (definition: GiftDefinition) => {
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
      if (variant === "photo" && postId) {
        // A photo Rose is recorded against the exact photo so its count can be shown.
        const result = await sendPhotoRose(recipientId, item.id, crypto.randomUUID(), postId);
        setSentOnThisPost(true);
        if (!result.duplicate) onCountChange?.(count + 1);
      } else {
        await sendCoinGift(recipientId, item.id, crypto.randomUUID());
      }
      toast.success(definition.cost + " Coins gift sent!");
      setOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not send Rose gift.");
    } finally {
      setBusy(false);
    }
  };

  if (!loaded || !user) return null;

  if (variant === "photo") {
    if (user.id === recipientId) {
      return count > 0 ? (
        <span className="rose-gift-photo-button" aria-label={`${count} Roses received`} title={`${count} Roses received`}>
          <img src={roseOne.url} alt="" width={640} height={640} className="rose-gift-photo-icon" />
          <span className="whitespace-nowrap text-[11px] font-semibold tabular-nums">{count}</span>
        </span>
      ) : null;
    }
    return (
      <button
        type="button"
        disabled={busy || !items.some((item) => item.name.toLowerCase() === "photo rose" && item.cost === 3)}
        onClick={() => void send(photoGiftDefinition)}
        className={`rose-gift-photo-button${sentOnThisPost || sent ? " rose-gift-photo-button-sent" : ""}`}
        aria-label={sentOnThisPost || sent ? "You sent a Rose" : "Send Rose for 3 Coins"}
        title="Rose · 3 Coins"
      >
        <img src={roseOne.url} alt="" width={640} height={640} className="rose-gift-photo-icon" />
        <span className="whitespace-nowrap text-[11px] font-semibold tabular-nums">{count}</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        disabled={busy || !items.some((item) => item.name.toLowerCase() === "rose" && item.cost === 5)}
        onClick={() => setOpen(true)}
        className="rose-gift-trigger"
        aria-label="Send Rose for 5 Coins"
        title="Rose · 5 Coins"
      >
        <img src={roseOne.url} alt="" width={640} height={640} className="rose-gift-trigger-image" />
        <span className="rose-gift-trigger-copy">
          <span className="rose-gift-trigger-name">Rose</span>
          <span className="rose-gift-trigger-cost">5 Coins</span>
        </span>
      </button>

      {open && (
        <div
          className="rose-gift-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busy) setOpen(false);
          }}
          role="presentation"
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="rose-gift-title"
            className="rose-gift-dialog"
          >
            <div className="rose-gift-handle" />
            <div className="rose-gift-heading">
              <Heart className="rose-gift-title-heart rose-gift-title-heart-left" fill="currentColor" aria-hidden="true" />
              <Heart className="rose-gift-title-heart rose-gift-title-heart-right" fill="currentColor" aria-hidden="true" />
              <div className="rose-gift-title-row">
                <img src={roseOne.url} alt="" width={640} height={640} className="rose-gift-title-image" loading="lazy" />
                <h2 id="rose-gift-title" className="rose-gift-title">Send a Rose</h2>
              </div>
              <div className="rose-gift-subtitle">
                <span aria-hidden="true" />
                <p>Choose your gift</p>
                <span aria-hidden="true" />
              </div>
            </div>

            <div className="rose-gift-grid">
              {giftDefinitions.map((gift) => {
                const available = items.some((item) => item.name.toLowerCase() === gift.name.toLowerCase() && item.cost === gift.cost);
                return (
                  <button
                    key={gift.name}
                    type="button"
                    disabled={busy || !available}
                    onClick={() => void send(gift)}
                    className={`rose-gift-card ${gift.cardClass}`}
                    aria-label={`Send ${gift.label} for ${gift.cost} Coins`}
                  >
                    <span className="rose-gift-art">
                      <CardHearts />
                      <img src={gift.artwork.url} alt="" width={640} height={640} className="rose-gift-art-image" loading="lazy" />
                    </span>
                    <span className="rose-gift-label">{gift.label}</span>
                    <span className="rose-gift-price">
                      <img src={roseGiftCoin.url} alt="" width={256} height={256} className="rose-gift-coin" loading="lazy" />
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
              className="rose-gift-cancel"
            >
              {busy ? "Sending..." : "Cancel"}
            </button>
          </section>
        </div>
      )}
    </>
  );
}
