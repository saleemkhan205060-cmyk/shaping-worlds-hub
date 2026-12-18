import { isAndroidNativeShell } from "./native-plugins";

// Privacy rules for session recording. Kept free of the LogRocket SDK so the
// rules can be tested on their own.

/** Session recording never runs inside the installed Android app. */
export function shouldStartSessionRecording(): boolean {
  if (typeof window === "undefined") return false;
  return !isAndroidNativeShell();
}

/** Search text and other values travel in the query string, so drop it. */
export function stripUrlDetails(url: string): string {
  const cut = url.search(/[?#]/);
  return cut === -1 ? url : url.slice(0, cut);
}

type RecordedTraffic = {
  url?: string;
  body?: string | null;
  headers?: Record<string, string | null | undefined>;
};

/** Keeps only where a request went and how it ended, never what it carried. */
export function sanitizeRecordedTraffic<T extends RecordedTraffic>(entry: T): T {
  if (typeof entry.url === "string") entry.url = stripUrlDetails(entry.url);
  entry.body = undefined;
  entry.headers = {};
  return entry;
}

/**
 * Website recording keeps layout, clicks and errors only: all on-screen and
 * typed text is masked and request/response contents are removed.
 */
export const sessionRecordingPrivacyOptions = {
  network: {
    isEnabled: true,
    requestSanitizer: sanitizeRecordedTraffic,
    responseSanitizer: sanitizeRecordedTraffic,
  },
  browser: { urlSanitizer: stripUrlDetails },
  console: {
    isEnabled: { log: false, info: false, debug: false, warn: true, error: true },
    shouldAggregateConsoleErrors: true,
  },
  dom: {
    isEnabled: true,
    textSanitizer: true,
    inputSanitizer: true,
    disablePageTitles: true,
  },
};
