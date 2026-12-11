/**
 * Pure rules for private-chat attachments. Shared by the server check, the
 * Messages screen and tests. The database send rule mirrors
 * `chatAttachmentDisplayKind`, so keep the extension lists identical there.
 */

export type ChatDisplayKind = "image" | "video" | "audio" | "file";

const IMAGE_EXT = ["png", "jpg", "jpeg", "gif", "webp", "avif"];
const AUDIO_EXT = ["mp3", "wav", "m4a", "ogg", "oga", "weba"];
const VIDEO_EXT = ["mp4", "webm", "mov", "m4v"];

/** How the chat displays an attachment, decided from its stored path only. */
export function chatAttachmentDisplayKind(path: string): ChatDisplayKind {
  const file = (path.split("/").pop() ?? "").toLowerCase();
  const dot = file.lastIndexOf(".");
  const ext = dot >= 0 ? file.slice(dot + 1) : "";
  if (IMAGE_EXT.includes(ext)) return "image";
  const isAudio = file.startsWith("voice-") || AUDIO_EXT.includes(ext);
  if (isAudio) return "audio";
  if (VIDEO_EXT.includes(ext)) return "video";
  return "file";
}

export type ChatVerdict =
  | { verdict: "allow" }
  | { verdict: "sensitive" }
  | { verdict: "block"; reason: string };

const BLOCK_REASONS = ["minors", "non_consent", "violence", "scam", "other"];

/** Reads the classifier's reply. Anything unreadable is `null`, never "allow". */
export function parseChatVerdict(content: string): ChatVerdict | null {
  const cleaned = content
    .trim()
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/, "")
    .trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const record = parsed as Record<string, unknown>;
  const verdict = record["verdict"];
  if (verdict === "allow") return { verdict: "allow" };
  if (verdict === "sensitive") return { verdict: "sensitive" };
  if (verdict === "block") {
    const reason = record["reason"];
    return {
      verdict: "block",
      reason: typeof reason === "string" && BLOCK_REASONS.includes(reason) ? reason : "other",
    };
  }
  return null;
}

/** Total tries for one check before the file is held. */
export const CHAT_CHECK_MAX_ATTEMPTS = 3;

export type ChatCheckOutcome =
  | { status: "ok"; sensitive: boolean }
  | { status: "blocked"; reason: string }
  | { status: "unchecked" }
  | { status: "adult_required"; who: "sender" | "recipient" };

/**
 * Decides what happens to a chat photo or video.
 * - No successful verdict: held ("unchecked"), never sent.
 * - Sensitive: only when both people confirmed 18+.
 */
export function resolveChatCheckOutcome(input: {
  verdict: ChatVerdict | null;
  senderAdult: boolean;
  recipientAdult: boolean;
}): ChatCheckOutcome {
  const { verdict } = input;
  if (!verdict) return { status: "unchecked" };
  if (verdict.verdict === "block") return { status: "blocked", reason: verdict.reason };
  if (verdict.verdict === "sensitive") {
    if (!input.senderAdult) return { status: "adult_required", who: "sender" };
    if (!input.recipientAdult) return { status: "adult_required", who: "recipient" };
    return { status: "ok", sensitive: true };
  }
  return { status: "ok", sensitive: false };
}

/** A date of birth counts only when the person is 18 or older today. */
export function isAdultDateOfBirth(dateOfBirth: string, today: Date = new Date()): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOfBirth);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dob = new Date(Date.UTC(year, month - 1, day));
  if (dob.getUTCFullYear() !== year || dob.getUTCMonth() !== month - 1 || dob.getUTCDate() !== day) return false;
  if (year < 1900) return false;
  const cutoff = new Date(Date.UTC(today.getUTCFullYear() - 18, today.getUTCMonth(), today.getUTCDate()));
  return dob.getTime() <= cutoff.getTime();
}
