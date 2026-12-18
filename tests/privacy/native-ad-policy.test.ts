import { describe, expect, test } from "bun:test";
import {
  MAX_AD_CONTENT_RATING,
  MIN_AD_REQUEST_INTERVAL_MS,
  isFullyVisible,
  mayRequestAd,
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
});
