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
  adSetupRetryDelayMs,
  isFullyVisible,
  mayRequestAd,
  mayRetryAdSetupEarly,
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
  addListener(eventName: string, listener: (info: unknown) => void): Promise<unknown>;
};

export type AdIssue = { at: number; stage: string; message: string };

type Slot = { id: string; element: HTMLElement };

const slots = new Map<string, Slot>();
// Set only once the consent check has answered AND the ad system has started.
let plugin: AdMobNextGenApi | null = null;
let api: AdMobNextGenApi | null = null;
let setupPromise: Promise<boolean> | null = null;
let listenersAdded = false;
let consentAnswered = false;
let sdkStarted = false;
let setupFailures = 0;
let lastSetupAttemptAt: number | null = null;
let setupRetryTimer: ReturnType<typeof setTimeout> | undefined;
let setupTriggersInstalled = false;
const recentIssues: AdIssue[] = [];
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

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  if (error && typeof error === "object") {
    const info = error as { code?: unknown; message?: unknown };
    const message = typeof info.message === "string" ? info.message : "";
    const code =
      typeof info.code === "number" || typeof info.code === "string" ? ` (code ${info.code})` : "";
    if (message || code) return `${message || "no message"}${code}`;
  }
  return "unknown error";
}

/**
 * Records a failure so it is never lost: written to the device log with a
 * fixed tag and kept in memory. Only Google's own error text is recorded,
 * nothing about the member.
 */
function logAdIssue(stage: string, error: unknown): void {
  const issue: AdIssue = { at: Date.now(), stage, message: describeError(error) };
  recentIssues.push(issue);
  if (recentIssues.length > 20) recentIssues.shift();
  console.warn(`[VIP Ads] ${stage} failed: ${issue.message}`);
}

function logAdInfo(message: string): void {
  console.info(`[VIP Ads] ${message}`);
}

/** The most recent ad failures of this session, oldest first. */
export function recentAdIssues(): AdIssue[] {
  return [...recentIssues];
}

async function addAdListeners(target: AdMobNextGenApi): Promise<void> {
  if (listenersAdded) return;
  listenersAdded = true;
  const listen = async (eventName: string, listener: (info: unknown) => void) => {
    try {
      await target.addListener(eventName, listener);
    } catch (error) {
      logAdIssue(`listener ${eventName}`, error);
    }
  };
  await Promise.all([
    listen("onNativeAdFailedToLoad", (info) => logAdIssue("ad load (onNativeAdFailedToLoad)", info)),
    listen("onNativeAdFailedToShow", (info) => logAdIssue("ad show (onNativeAdFailedToShow)", info)),
    listen("onConsentError", (info) => logAdIssue("consent (onConsentError)", info)),
    listen("onNativeAdLoaded", () => logAdInfo("ad loaded")),
    listen("onNativeAdImpression", () => logAdInfo("ad impression recorded")),
  ]);
}

// One attempt: load the plugin, ask for consent, start the ad system. Each
// step that already succeeded is kept, so a retry repeats only what failed.
async function runSetup(): Promise<boolean> {
  lastSetupAttemptAt = Date.now();
  if (!api) {
    try {
      const mod = (await import("capacitor-admob-nextgen")) as unknown as {
        AdMobNextGen: AdMobNextGenApi;
      };
      api = mod.AdMobNextGen;
    } catch (error) {
      logAdIssue("plugin load", error);
      return false;
    }
  }
  const target = api;
  await addAdListeners(target);

  // 1. Consent first. Shows Google's form when one is required. No ad is ever
  //    requested until this check has answered.
  if (!consentAnswered) {
    try {
      applyConsent(await target.requestConsentInfo({ tagForUnderAgeOfConsent: false }));
      consentAnswered = true;
      logAdInfo(
        `consent check answered: canRequestAds=${consent.canRequestAds}, privacyOptionsRequired=${consent.privacyOptionsRequired}`,
      );
    } catch (error) {
      applyConsent(null);
      logAdIssue("consent check (requestConsentInfo)", error);
      return false;
    }
  }

  // 2. Start the ad system with the consent gathered above.
  if (!sdkStarted) {
    try {
      await target.initialize({
        maxAdContentRating: MAX_AD_CONTENT_RATING,
        tagForChildDirectedTreatment: false,
        tagForUnderAgeOfConsent: false,
      });
      sdkStarted = true;
      logAdInfo("ad system started");
    } catch (error) {
      logAdIssue("ad system start (initialize)", error);
      return false;
    }
  }

  plugin = target;
  return true;
}

function scheduleSetupRetry(): void {
  clearTimeout(setupRetryTimer);
  const delay = adSetupRetryDelayMs(setupFailures);
  logAdInfo(`ad setup will be retried in ${Math.round(delay / 1000)} seconds (attempt ${setupFailures} failed)`);
  setupRetryTimer = setTimeout(() => void attemptSetup(), delay);
}

// Resolves to whether the plugin is ready. It must never resolve to the plugin
// itself: a Capacitor plugin is a proxy that answers every property, so a
// promise would call its non-existent `then()` method and fail.
function attemptSetup(): Promise<boolean> {
  if (plugin) return Promise.resolve(true);
  if (setupPromise) return setupPromise;
  clearTimeout(setupRetryTimer);
  setupRetryTimer = undefined;
  setupPromise = runSetup()
    .catch((error: unknown) => {
      logAdIssue("ad setup", error);
      return false;
    })
    .then((ready) => {
      setupPromise = null;
      if (ready) {
        setupFailures = 0;
        // An ad space may have been waiting for setup to finish.
        if (slots.size > 0) void onSettled();
      } else {
        // A temporary failure must not switch ads off for the whole session.
        setupFailures += 1;
        scheduleSetupRetry();
      }
      return ready;
    });
  return setupPromise;
}

/**
 * Whether the ad system is ready. Starts the first attempt; after a failure it
 * waits for the scheduled retry instead of hammering Google on every scroll.
 */
async function loadPlugin(): Promise<boolean> {
  if (plugin) return true;
  if (setupPromise) return setupPromise;
  if (setupFailures > 0) return false;
  return attemptSetup();
}

/** Coming back to the app or regaining a connection retries a failed setup early. */
function retrySetupEarly(): void {
  if (plugin || setupPromise || setupFailures === 0) return;
  if (!mayRetryAdSetupEarly(lastSetupAttemptAt, Date.now())) return;
  void attemptSetup();
}

function installSetupTriggers(): void {
  if (setupTriggersInstalled || typeof window === "undefined") return;
  setupTriggersInstalled = true;
  window.addEventListener("online", retrySetupEarly);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") retrySetupEarly();
  });
}

/** Runs the consent check at app launch. Does nothing outside the Android app. */
export function prepareNativeAds(): void {
  if (!nativeAdsAvailable()) return;
  installSetupTriggers();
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
  try {
    applyConsent(await plugin.showPrivacyOptionsForm());
  } catch (error) {
    // The earlier consent answer stays in force; the caller is told it failed.
    logAdIssue("privacy choices form (showPrivacyOptionsForm)", error);
    throw error;
  }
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
  void plugin?.hideNativeAd().catch((error: unknown) => logAdIssue("ad hide (hideNativeAd)", error));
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
  } catch (error) {
    // Offline, no fill, wrong ad unit type: the space stays empty, the reason is kept.
    logAdIssue("ad request (showNativeAd)", error);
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
