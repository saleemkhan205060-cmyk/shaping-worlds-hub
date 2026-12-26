import { describe, expect, test } from "bun:test";
import {
  AD_SETUP_RETRY_DELAYS_MS,
  MAX_AD_CONTENT_RATING,
  MIN_AD_REQUEST_INTERVAL_MS,
  adSetupRetryDelayMs,
  isFullyVisible,
  mayRequestAd,
  mayRetryAdSetupEarly,
  msUntilAdRequestAllowed,
} from "../../src/lib/native-ad-policy";

const ready = {
  canRequestAds: true,
  scrolling: false,
  fullyVisible: true,
  unobstructed: true,
  lastRequestAt: null as number | null,
  now: 1_000_000,
};

describe("native ad request rules", () => {
  test("no ad is requested before consent allows it", () => {
    expect(mayRequestAd({ ...ready, canRequestAds: false })).toBe(false);
    expect(mayRequestAd(ready)).toBe(true);
  });

  test("no ad is requested while scrolling", () => {
    expect(mayRequestAd({ ...ready, scrolling: true })).toBe(false);
  });

  test("an ad space must be fully on screen", () => {
    const space = { x: 10, y: 100, width: 170, height: 200 };
    expect(isFullyVisible(space, 393, 690)).toBe(true);
    expect(isFullyVisible({ ...space, y: -1 }, 393, 690)).toBe(false);
    expect(isFullyVisible({ ...space, y: 500 }, 393, 690)).toBe(false);
    expect(mayRequestAd({ ...ready, fullyVisible: false })).toBe(false);
  });

  test("a covered ad space gets no ad", () => {
    expect(mayRequestAd({ ...ready, unobstructed: false })).toBe(false);
  });

  test("at least 60 seconds pass between ad requests", () => {
    expect(MIN_AD_REQUEST_INTERVAL_MS).toBe(60_000);
    expect(mayRequestAd({ ...ready, lastRequestAt: ready.now - 59_999 })).toBe(false);
    expect(msUntilAdRequestAllowed(ready.now - 59_000, ready.now)).toBe(1_000);
    expect(mayRequestAd({ ...ready, lastRequestAt: ready.now - 60_000 })).toBe(true);
  });

  test("maximum ad content rating is Teen", () => {
    expect(MAX_AD_CONTENT_RATING).toBe("T");
  });

  test("a failed consent check or start-up is retried after 30 seconds, 2 minutes, then every 5 minutes", () => {
    expect([...AD_SETUP_RETRY_DELAYS_MS]).toEqual([30_000, 120_000, 300_000]);
    expect(adSetupRetryDelayMs(1)).toBe(30_000);
    expect(adSetupRetryDelayMs(2)).toBe(120_000);
    expect(adSetupRetryDelayMs(3)).toBe(300_000);
    expect(adSetupRetryDelayMs(50)).toBe(300_000);
    expect(adSetupRetryDelayMs(0)).toBe(30_000);
  });

  test("an early retry never runs within 30 seconds of the last attempt", () => {
    expect(mayRetryAdSetupEarly(null, ready.now)).toBe(true);
    expect(mayRetryAdSetupEarly(ready.now - 29_999, ready.now)).toBe(false);
    expect(mayRetryAdSetupEarly(ready.now - 30_000, ready.now)).toBe(true);
  });

  test("a failed consent check never allows an ad request", () => {
    // Until Google's consent check answers, canRequestAds stays false.
    expect(mayRequestAd({ ...ready, canRequestAds: false, lastRequestAt: null })).toBe(false);
  });
});
