// Rules for when a native ad may be requested. Kept free of the ad plugin so
// they can be tested on their own.

/** Google recommends an ad stays for at least 60 seconds before a new one is requested. */
export const MIN_AD_REQUEST_INTERVAL_MS = 60_000;
/** How long the page must be still before an ad space counts as settled. */
export const SCROLL_SETTLE_MS = 300;
/** Highest ad content rating the app accepts (T = Teen). */
export const MAX_AD_CONTENT_RATING = "T" as const;

export type AdRect = { x: number; y: number; width: number; height: number };

/** True only when the whole ad space is on screen. */
export function isFullyVisible(rect: AdRect, viewportWidth: number, viewportHeight: number): boolean {
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    rect.x >= 0 &&
    rect.y >= 0 &&
    rect.x + rect.width <= viewportWidth &&
    rect.y + rect.height <= viewportHeight
  );
}

/** Milliseconds left before another ad may be requested; 0 when one is allowed now. */
export function msUntilAdRequestAllowed(lastRequestAt: number | null, now: number): number {
  if (lastRequestAt === null) return 0;
  return Math.max(0, lastRequestAt + MIN_AD_REQUEST_INTERVAL_MS - now);
}

export function sameAdRect(a: AdRect, b: AdRect): boolean {
  return (
    Math.abs(a.x - b.x) < 1 &&
    Math.abs(a.y - b.y) < 1 &&
    Math.abs(a.width - b.width) < 1 &&
    Math.abs(a.height - b.height) < 1
  );
}

/** Every condition must hold before the app asks Google for an ad. */
export function mayRequestAd(state: {
  canRequestAds: boolean;
  scrolling: boolean;
  fullyVisible: boolean;
  unobstructed: boolean;
  lastRequestAt: number | null;
  now: number;
}): boolean {
  return (
    state.canRequestAds &&
    !state.scrolling &&
    state.fullyVisible &&
    state.unobstructed &&
    msUntilAdRequestAllowed(state.lastRequestAt, state.now) === 0
  );
}

/**
 * Waits between attempts when the consent check or the ad system start-up
 * fails: 30 seconds, 2 minutes, then every 5 minutes. A temporary failure
 * (no connection at launch) must not switch ads off until the app is closed.
 */
export const AD_SETUP_RETRY_DELAYS_MS = [30_000, 120_000, 300_000] as const;

/** Delay before the next attempt after `failures` failed attempts in a row. */
export function adSetupRetryDelayMs(failures: number): number {
  const last = AD_SETUP_RETRY_DELAYS_MS.length - 1;
  const index = Math.min(Math.max(Math.floor(failures) - 1, 0), last);
  return AD_SETUP_RETRY_DELAYS_MS[index] ?? 300_000;
}

/**
 * Whether an early retry (app back in the foreground, connection back) may run
 * now: never more often than the shortest retry delay.
 */
export function mayRetryAdSetupEarly(lastAttemptAt: number | null, now: number): boolean {
  return lastAttemptAt === null || now - lastAttemptAt >= AD_SETUP_RETRY_DELAYS_MS[0];
}
