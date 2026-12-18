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

/* ---------- What a file really is, read from its bytes ---------- */

/**
 * `image` / `video`: the bytes are a photo or a video, whatever the name says.
 * `media_unknown`: a media container whose tracks could not be read; treated
 * as a video so it is never waved through.
 * `other`: anything else (voice notes, documents, archives).
 */
export type SniffedKind = "image" | "video" | "media_unknown" | "other";

const ascii = (bytes: Uint8Array, start: number, length: number): string => {
  let out = "";
  for (let i = start; i < start + length && i < bytes.length; i++) out += String.fromCharCode(bytes[i] ?? 0);
  return out;
};

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0): boolean =>
  signature.every((value, i) => bytes[offset + i] === value);

const HEIF_BRANDS = ["avif", "avis", "heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"];
const MP4_TOP_BOXES = ["ftyp", "moov", "mdat", "wide", "free", "skip"];

/** True when the file starts like an MP4 / MOV / 3GP style container. */
export function isMp4Family(head: Uint8Array): boolean {
  return MP4_TOP_BOXES.includes(ascii(head, 4, 4));
}

/** Looks for MP4 track handlers: "vide" means a picture track, "soun" a sound track. */
function mp4Tracks(bytes: Uint8Array): { video: boolean; audio: boolean } {
  let video = false;
  let audio = false;
  for (let i = 0; i + 16 <= bytes.length; i++) {
    if (bytes[i] !== 0x68 || bytes[i + 1] !== 0x64 || bytes[i + 2] !== 0x6c || bytes[i + 3] !== 0x72) continue;
    const handler = ascii(bytes, i + 12, 4);
    if (handler === "vide") video = true;
    else if (handler === "soun") audio = true;
  }
  return { video, audio };
}

/** Reads WebM / Matroska codec names from the header, before the media data starts. */
function matroskaTracks(head: Uint8Array): { video: boolean; audio: boolean } {
  let end = head.length;
  for (let i = 0; i + 4 <= head.length; i++) {
    // The index near the top also names the media data; that mention
    // (a seek entry, marked 53 AB 84) is not where the media data starts.
    if (startsWith(head, [0x1f, 0x43, 0xb6, 0x75], i) && !(i >= 3 && startsWith(head, [0x53, 0xab, 0x84], i - 3))) {
      end = i;
      break;
    }
  }
  let video = false;
  let audio = false;
  for (let i = 0; i + 4 <= end; i++) {
    if (head[i] !== 0x86 || ((head[i + 1] ?? 0) & 0x80) === 0 || head[i + 3] !== 0x5f) continue;
    if (head[i + 2] === 0x56) video = true;
    else if (head[i + 2] === 0x41) audio = true;
  }
  return { video, audio };
}

/**
 * Decides what a file is from its first bytes (and, for MP4-style files whose
 * index sits at the end, its last bytes). Never trusts the file name.
 */
export function sniffChatFileKind(head: Uint8Array, tail?: Uint8Array | null): SniffedKind {
  if (startsWith(head, [0xff, 0xd8, 0xff])) return "image"; // JPEG
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47])) return "image"; // PNG
  if (ascii(head, 0, 4) === "GIF8") return "image";
  if (startsWith(head, [0x49, 0x49, 0x2a, 0x00]) || startsWith(head, [0x4d, 0x4d, 0x00, 0x2a])) return "image"; // TIFF
  if (ascii(head, 0, 2) === "BM" && startsWith(head, [0, 0, 0, 0], 6)) return "image"; // BMP
  if (startsWith(head, [0xff, 0x0a]) || startsWith(head, [0, 0, 0, 0x0c, 0x4a, 0x58, 0x4c, 0x20])) return "image"; // JPEG XL
  if (startsWith(head, [0, 0, 0, 0x0c, 0x6a, 0x50, 0x20, 0x20])) return "image"; // JPEG 2000

  if (ascii(head, 0, 4) === "RIFF") {
    const form = ascii(head, 8, 4);
    if (form === "WEBP") return "image";
    if (form === "AVI ") return "video";
    return "other"; // WAV and other sound files
  }

  if (isMp4Family(head)) {
    if (ascii(head, 4, 4) === "ftyp" && HEIF_BRANDS.includes(ascii(head, 8, 4).toLowerCase())) return "image";
    const inHead = mp4Tracks(head);
    const inTail = tail ? mp4Tracks(tail) : { video: false, audio: false };
    if (inHead.video || inTail.video) return "video";
    if (inHead.audio || inTail.audio) return "other";
    return "media_unknown";
  }

  if (startsWith(head, [0x1a, 0x45, 0xdf, 0xa3])) {
    const tracks = matroskaTracks(head);
    if (tracks.video) return "video";
    if (tracks.audio) return "other";
    return "media_unknown";
  }

  if (ascii(head, 0, 4) === "OggS") {
    const start = ascii(head, 0, Math.min(head.length, 4096));
    return start.includes("theora") || start.includes("OVP80") ? "video" : "other";
  }

  if (ascii(head, 0, 3) === "FLV") return "video";
  if (startsWith(head, [0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11])) return "media_unknown"; // WMV / WMA
  if (startsWith(head, [0, 0, 1, 0xba]) || startsWith(head, [0, 0, 1, 0xb3])) return "video"; // MPEG
  if (head[0] === 0x47 && head[188] === 0x47 && head[376] === 0x47) return "video"; // MPEG-TS

  return "other";
}

export type ChatAttachmentPlan =
  /** Run the safety check on it as a photo or as a video. */
  | { action: "classify"; as: "image" | "video" }
  /** A real voice note or document: nothing to look at, record the pass. */
  | { action: "pass" }
  /** A photo or video sent as something else: refused. */
  | { action: "wrong_type" };

/**
 * Decides how an attachment is handled from three facts: how the chat will
 * show it (its path), what its bytes really are, and what the app said it is.
 * A photo or video can never take the "pass" route.
 */
export function planChatAttachmentCheck(input: {
  displayKind: ChatDisplayKind;
  sniffed: SniffedKind;
  claimed: "image" | "video" | "file";
}): ChatAttachmentPlan {
  const { displayKind, sniffed, claimed } = input;
  if (displayKind === "image" || displayKind === "video") return { action: "classify", as: displayKind };

  const really = sniffed === "media_unknown" ? "video" : sniffed;
  if (really === "image" || really === "video") {
    // Shown as a voice note or document but really a photo or video: only
    // accepted when the app sent it for checking as exactly that.
    return claimed === really ? { action: "classify", as: really } : { action: "wrong_type" };
  }
  if (claimed === "image" || claimed === "video") return { action: "classify", as: claimed };
  return { action: "pass" };
}
