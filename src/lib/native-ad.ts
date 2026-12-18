/**
 * Native AdMob overlay manager (Android only).
 *
 * The capacitor-admob-nextgen plugin renders a native ad as an overlay at fixed
 * screen coordinates, not as an inline DOM element. It cannot move an ad: every
 * `showNativeAd` call requests a brand-new ad. So this module:
 *   - asks Google for consent (UMP) before the ad system starts, and requests
 *     ads only when Google allows it;
 *   - requests one ad only when an ad space is fully on screen, not covered by
 *     anything, and scrolling has stopped;
 *   - never requests another ad within 60 seconds;
 *   - hides the ad as soon as its space moves or gets covered.
 *
 * Everything here is a no-op outside the native Android shell, so the website
 * never loads the plugin, never renders an ad, and never reserves space.
 */
import { hasNativePlugin, isNativeShell } from "@/lib/native-plugins";
import {
  MAX_AD_CONTENT_RATING,
  SCROLL_SETTLE_MS,
  isFullyVisible,
  mayRequestAd,
  msUntilAdRequestAllowed,
  sameAdRect,
  type AdRect,
} from "@/lib/native-ad-policy";

const AD_UNIT_ID = "ca-app-pub-2264861631936875/2027702345";
const PLUGIN_NAME = "AdMobNextGen";
const WATCH_MS = 500;

type ConsentResult = { canRequestAds: boolean; isPrivacyOptionsRequired: boolean };

type AdMobNextGenApi = {
  requestConsentInfo(options?: { tagForUnderAgeOfConsent?: boolean }): Promise<ConsentResult>;
  showPrivacyOptionsForm(): Promise<ConsentResult>;
  initialize(options: {
    maxAdContentRating?: "G" | "PG" | "T" | "MA" | "";
    tagForChildDirectedTreatment?: boolean;
    tagForUnderAgeOfConsent?: boolean;
  }): Promise<unknown>;
  showNativeAd(options: {
    adUnitId: string;
    template?: "small" | "medium";
    x?: number;
    y?: number;
    width?: number;
    height?: number;
  }): Promise<{ width: number; height: number }>;
  hideNativeAd(): Promise<void>;
};

type Slot = { id: string; element: HTMLElement };

const slots = new Map<string, Slot>();
let plugin: AdMobNextGenApi | null = null;
let initPromise: Promise<boolean> | null = null;
// Ads stay off until Google's consent check says they may be requested.
let consent = { canRequestAds: false, privacyOptionsRequired: false };
let listenerInstalled = false;
let scrolling = false;
let requesting = false;
let shown: { slotId: string; rect: AdRect } | null = null;
let lastRequestAt: number | null = null;
let settleTimer: ReturnType<typeof setTimeout> | undefined;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let watchTimer: ReturnType<typeof setInterval> | undefined;

/** True only in the installed Android app with the native ad plugin bundled. */
export function nativeAdsAvailable(): boolean {
  return isNativeShell() && hasNativePlugin(PLUGIN_NAME);
}

function applyConsent(result: ConsentResult | null | undefined): void {
  consent = {
    canRequestAds: result?.canRequestAds === true,
    privacyOptionsRequired: result?.isPrivacyOptionsRequired === true,
  };
}

// Resolves to whether the plugin is ready. It must never resolve to the plugin
// itself: a Capacitor plugin is a proxy that answers every property, so a
// promise would call its non-existent `then()` method and fail.
async function loadPlugin(): Promise<boolean> {
  if (plugin) return true;
  if (initPromise) return initPromise;
  initPromise = (async () => {
    try {
      const mod = (await import("capacitor-admob-nextgen")) as unknown as {
        AdMobNextGen: AdMobNextGenApi;
      };
      const api = mod.AdMobNextGen;
      // 1. Consent first. Shows Google's form when one is required. If the
      //    check fails, ads stay off for this session.
      try {
        applyConsent(await api.requestConsentInfo({ tagForUnderAgeOfConsent: false }));
      } catch {
        applyConsent(null);
      }
      // 2. Start the ad system with the consent gathered above.
      await api.initialize({
        maxAdContentRating: MAX_AD_CONTENT_RATING,
        tagForChildDirectedTreatment: false,
        tagForUnderAgeOfConsent: false,
      });
      plugin = api;
      return true;
    } catch {
      return false;
    }
  })();
  return initPromise;
}

/** Runs the consent check at app launch. Does nothing outside the Android app. */
export function prepareNativeAds(): void {
  if (!nativeAdsAvailable()) return;
  void loadPlugin();
}

/** Whether Google requires a "Privacy choices" entry for this user. */
export async function adPrivacyOptionsRequired(): Promise<boolean> {
  if (!nativeAdsAvailable()) return false;
  return (await loadPlugin()) && consent.privacyOptionsRequired;
}

/** Reopens Google's consent form so the user can change their choices. */
export async function showAdPrivacyOptions(): Promise<void> {
  if (!(await loadPlugin()) || !plugin) return;
  applyConsent(await plugin.showPrivacyOptionsForm());
  if (!consent.canRequestAds) hideAd();
}

function rectOf(element: HTMLElement): AdRect {
  const r = element.getBoundingClientRect();
  return { x: r.left, y: r.top, width: r.width, height: r.height };
}

/** True when nothing (header, bottom bar, menu, dialog) sits on top of the ad space. */
function unobstructed(element: HTMLElement, rect: AdRect): boolean {
  const inset = 2;
  const points: Array<[number, number]> = [
    [rect.x + rect.width / 2, rect.y + rect.height / 2],
    [rect.x + inset, rect.y + inset],
    [rect.x + rect.width - inset, rect.y + inset],
    [rect.x + inset, rect.y + rect.height - inset],
    [rect.x + rect.width - inset, rect.y + rect.height - inset],
  ];
  return points.every(([x, y]) => {
    const top = document.elementFromPoint(x, y);
    // The space's own frame counts as the space (rounded corners hit the frame).
    return !!top && (element.contains(top) || top === element.parentElement);
  });
}

function eligibleSlot(): { slot: Slot; rect: AdRect } | null {
  for (const slot of slots.values()) {
    const rect = rectOf(slot.element);
    if (!isFullyVisible(rect, window.innerWidth, window.innerHeight)) continue;
    if (!unobstructed(slot.element, rect)) continue;
    return { slot, rect };
  }
  return null;
}

function shownStillInPlace(): boolean {
  if (!shown) return false;
  const slot = slots.get(shown.slotId);
  if (!slot) return false;
  const rect = rectOf(slot.element);
  return sameAdRect(rect, shown.rect) && unobstructed(slot.element, rect);
}

function hideAd(): void {
  if (watchTimer !== undefined) {
    clearInterval(watchTimer);
    watchTimer = undefined;
  }
  if (!shown) return;
  shown = null;
  void plugin?.hideNativeAd().catch(() => {});
}

async function onSettled(): Promise<void> {
  if (scrolling || requesting || shown) return;
  if (!(await loadPlugin())) return;
  const api = plugin;
  if (!api || scrolling || requesting || shown) return;
  const found = eligibleSlot();
  const now = Date.now();
  if (
    !mayRequestAd({
      canRequestAds: consent.canRequestAds,
      scrolling,
      fullyVisible: !!found,
      unobstructed: !!found,
      lastRequestAt,
      now,
    })
  ) {
    // An ad space is waiting but the 60 seconds are not over: try again then.
    const wait = msUntilAdRequestAllowed(lastRequestAt, now);
    if (found && consent.canRequestAds && wait > 0) {
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => void onSettled(), wait);
    }
    return;
  }
  if (!found) return;

  requesting = true;
  // Counted even when no ad comes back, so a failed request is never repeated quickly.
  lastRequestAt = now;
  try {
    await api.showNativeAd({
      adUnitId: AD_UNIT_ID,
      template: "small",
      x: Math.round(found.rect.x),
      y: Math.round(found.rect.y),
      width: Math.round(found.rect.width),
      height: Math.round(found.rect.height),
    });
    shown = { slotId: found.slot.id, rect: found.rect };
    // The space may have moved or been covered while the ad was loading.
    if (!shownStillInPlace()) {
      hideAd();
    } else {
      watchTimer = setInterval(() => {
        if (!shownStillInPlace()) hideAd();
      }, WATCH_MS);
    }
  } catch {
    /* ad load failed (offline, no fill): leave the space empty */
  } finally {
    requesting = false;
  }
}

function onMove(): void {
  // A scroll elsewhere on the page that leaves the ad space where it is changes nothing.
  if (shown && shownStillInPlace()) return;
  hideAd();
  scrolling = true;
  clearTimeout(settleTimer);
  settleTimer = setTimeout(() => {
    scrolling = false;
    void onSettled();
  }, SCROLL_SETTLE_MS);
}

function installListeners(): void {
  if (listenerInstalled || typeof window === "undefined") return;
  listenerInstalled = true;
  window.addEventListener("scroll", onMove, { passive: true, capture: true });
  window.addEventListener("resize", onMove, { passive: true });
}

/**
 * Register an ad space. Returns an unregister function that also hides the
 * overlay if this space was the visible one.
 */
export function registerNativeAdSlot(slot: Slot): () => void {
  if (!nativeAdsAvailable()) return () => {};
  slots.set(slot.id, slot);
  installListeners();
  onMove();
  return () => {
    slots.delete(slot.id);
    if (shown?.slotId === slot.id || slots.size === 0) hideAd();
  };
}
