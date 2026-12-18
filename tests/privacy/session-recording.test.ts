import { describe, expect, test } from "bun:test";
import {
  sanitizeRecordedTraffic,
  sessionRecordingPrivacyOptions,
  shouldStartSessionRecording,
  stripUrlDetails,
} from "../../src/lib/logrocket-privacy";

function withWindow(capacitor: unknown, run: () => void) {
  const g = globalThis as { window?: unknown };
  const before = g.window;
  g.window = capacitor ? { Capacitor: capacitor } : {};
  try {
    run();
  } finally {
    g.window = before;
  }
}

describe("session recording privacy", () => {
  test("never starts inside the Android app", () => {
    withWindow({ isNativePlatform: () => true, getPlatform: () => "android" }, () => {
      expect(shouldStartSessionRecording()).toBe(false);
    });
  });

  test("starts on the website", () => {
    withWindow(null, () => expect(shouldStartSessionRecording()).toBe(true));
  });

  test("website recording masks typed and on-screen text", () => {
    expect(sessionRecordingPrivacyOptions.dom.textSanitizer).toBe(true);
    expect(sessionRecordingPrivacyOptions.dom.inputSanitizer).toBe(true);
  });

  test("request and response contents are removed", () => {
    const cleaned = sanitizeRecordedTraffic({
      url: "https://x.test/rest/v1/profiles?username=ilike.*secret*",
      body: '{"content":"private message"}',
      headers: { authorization: "Bearer token" },
      status: 200,
    });
    expect(cleaned.url).toBe("https://x.test/rest/v1/profiles");
    expect(cleaned.body).toBeUndefined();
    expect(cleaned.headers).toEqual({});
    expect(cleaned.status).toBe(200);
  });

  test("search text is removed from recorded page addresses", () => {
    expect(stripUrlDetails("https://viplifes.com/search?q=secret&tab=users")).toBe("https://viplifes.com/search");
  });
});
