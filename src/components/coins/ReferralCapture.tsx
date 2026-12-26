import { useEffect } from "react";
import { useAuth } from "@/hooks/use-auth";
import { attachReferral } from "@/lib/coins-member";
import { normalizeReferralCode } from "@/lib/coin-rules";

const STORAGE_KEY = "vip_referral_code";
const KEEP_MS = 14 * 24 * 60 * 60 * 1000;

type Stored = { code: string; at: number };

function readStored(): Stored | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw) as Partial<Stored>;
    const code = normalizeReferralCode(stored.code);
    if (!code || typeof stored.at !== "number" || Date.now() - stored.at > KEEP_MS) {
      window.localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return { code, at: stored.at };
  } catch {
    return null;
  }
}

/**
 * Remembers an invite code from a "?ref=" link and, once the visitor is signed
 * in, links their account to it. It renders nothing, never touches the Sign Up
 * or Sign In screens, and contacts the server only when a code was stored.
 */
export function ReferralCapture() {
  const { user } = useAuth();

  useEffect(() => {
    try {
      const code = normalizeReferralCode(new URLSearchParams(window.location.search).get("ref"));
      if (code) window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ code, at: Date.now() }));
    } catch {
      /* storage unavailable: the invite is simply not remembered */
    }
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    const stored = readStored();
    if (!stored) return;
    let alive = true;
    void attachReferral(stored.code)
      .then((status) => {
        // "off" means coins are not switched on yet: keep the code for later.
        if (!alive || status === "off") return;
        try {
          window.localStorage.removeItem(STORAGE_KEY);
        } catch {
          /* ignore */
        }
      })
      .catch((error: unknown) => {
        console.warn("[VIP Coins] invite link not applied:", error instanceof Error ? error.message : error);
      });
    return () => {
      alive = false;
    };
  }, [user?.id]);

  return null;
}
