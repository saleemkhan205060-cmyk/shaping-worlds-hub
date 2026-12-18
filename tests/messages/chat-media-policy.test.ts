import { describe, expect, test } from "bun:test";
import {
  chatAttachmentDisplayKind,
  isAdultDateOfBirth,
  parseChatVerdict,
  resolveChatCheckOutcome,
} from "../../src/lib/chat-media-policy";

describe("chat attachment display kind", () => {
  test("photos and videos are recognised from the stored path", () => {
    expect(chatAttachmentDisplayKind("u1/1700-abc.JPG")).toBe("image");
    expect(chatAttachmentDisplayKind("u1/1700-abc.mp4")).toBe("video");
    expect(chatAttachmentDisplayKind("u1/1700-abc.webm")).toBe("video");
  });

  test("voice notes and documents are not treated as photos or videos", () => {
    expect(chatAttachmentDisplayKind("u1/voice-1700-abc.webm")).toBe("audio");
    expect(chatAttachmentDisplayKind("u1/1700-abc.pdf")).toBe("file");
    expect(chatAttachmentDisplayKind("u1/noextension")).toBe("file");
  });
});

describe("chat safety verdict", () => {
  test("an unreadable or unknown reply is never treated as allowed", () => {
    expect(parseChatVerdict("")).toBeNull();
    expect(parseChatVerdict("looks fine")).toBeNull();
    expect(parseChatVerdict('{"safe":true}')).toBeNull();
    expect(parseChatVerdict('{"verdict":"maybe"}')).toBeNull();
  });

  test("valid replies are read, including fenced JSON", () => {
    expect(parseChatVerdict('{"verdict":"allow"}')).toEqual({ verdict: "allow" });
    expect(parseChatVerdict('```json\n{"verdict":"sensitive"}\n```')).toEqual({ verdict: "sensitive" });
    expect(parseChatVerdict('{"verdict":"block","reason":"minors"}')).toEqual({ verdict: "block", reason: "minors" });
    expect(parseChatVerdict('{"verdict":"block","reason":"weird"}')).toEqual({ verdict: "block", reason: "other" });
  });
});

describe("what happens to a chat photo or video", () => {
  const adults = { senderAdult: true, recipientAdult: true };

  test("a failed check holds the file and never sends it", () => {
    expect(resolveChatCheckOutcome({ verdict: null, ...adults })).toEqual({ status: "unchecked" });
  });

  test("normal media is sent without an 18+ confirmation", () => {
    expect(
      resolveChatCheckOutcome({ verdict: { verdict: "allow" }, senderAdult: false, recipientAdult: false }),
    ).toEqual({ status: "ok", sensitive: false });
  });

  test("sensitive media is sent, marked sensitive, only when both confirmed 18+", () => {
    expect(resolveChatCheckOutcome({ verdict: { verdict: "sensitive" }, ...adults })).toEqual({
      status: "ok",
      sensitive: true,
    });
    expect(
      resolveChatCheckOutcome({ verdict: { verdict: "sensitive" }, senderAdult: false, recipientAdult: true }),
    ).toEqual({ status: "adult_required", who: "sender" });
    expect(
      resolveChatCheckOutcome({ verdict: { verdict: "sensitive" }, senderAdult: true, recipientAdult: false }),
    ).toEqual({ status: "adult_required", who: "recipient" });
  });

  test("minors, non-consent, violence and scam stay blocked even between confirmed adults", () => {
    for (const reason of ["minors", "non_consent", "violence", "scam"]) {
      expect(resolveChatCheckOutcome({ verdict: { verdict: "block", reason }, ...adults })).toEqual({
        status: "blocked",
        reason,
      });
    }
  });
});

describe("18+ confirmation", () => {
  const today = new Date(Date.UTC(2026, 11, 11));

  test("exactly 18 today counts, one day short does not", () => {
    expect(isAdultDateOfBirth("2008-12-11", today)).toBe(true);
    expect(isAdultDateOfBirth("2008-12-12", today)).toBe(false);
  });

  test("invalid dates are rejected", () => {
    expect(isAdultDateOfBirth("", today)).toBe(false);
    expect(isAdultDateOfBirth("2000-02-31", today)).toBe(false);
    expect(isAdultDateOfBirth("11/12/2000", today)).toBe(false);
  });
});

import { planChatAttachmentCheck, sniffChatFileKind } from "../../src/lib/chat-media-policy";

const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));
const pad = (b: Uint8Array, size = 64) => {
  const out = new Uint8Array(Math.max(size, b.length));
  out.set(b);
  return out;
};
const mp4 = (brand: string, handler?: string) =>
  pad(bytes([0, 0, 0, 0x18], "ftyp", brand, [0, 0, 0, 0], ...(handler ? ["hdlr", [0, 0, 0, 0, 0, 0, 0, 0], handler] : [])));
const webm = (codec: string) => pad(bytes([0x1a, 0x45, 0xdf, 0xa3], [0, 0, 0], [0x86, 0x80 | codec.length], codec));

describe("what a chat file really is", () => {
  test("photos are recognised from their content, whatever they are called", () => {
    expect(sniffChatFileKind(pad(bytes([0xff, 0xd8, 0xff, 0xe0])))).toBe("image");
    expect(sniffChatFileKind(pad(bytes([0x89], "PNG")))).toBe("image");
    expect(sniffChatFileKind(pad(bytes("GIF89a")))).toBe("image");
    expect(sniffChatFileKind(pad(bytes("RIFF", [0, 0, 0, 0], "WEBP")))).toBe("image");
    expect(sniffChatFileKind(mp4("heic"))).toBe("image");
  });

  test("videos are recognised, and sound-only recordings are not videos", () => {
    expect(sniffChatFileKind(mp4("isom", "vide"))).toBe("video");
    expect(sniffChatFileKind(mp4("isom", "soun"))).toBe("other");
    expect(sniffChatFileKind(webm("V_VP9"))).toBe("video");
    expect(sniffChatFileKind(webm("A_OPUS"))).toBe("other");
    expect(sniffChatFileKind(pad(bytes("RIFF", [0, 0, 0, 0], "AVI ")))).toBe("video");
    expect(sniffChatFileKind(pad(bytes("RIFF", [0, 0, 0, 0], "WAVE")))).toBe("other");
  });

  test("a browser voice recording whose index mentions the media data is still a voice note", () => {
    const recording = pad(
      bytes([0x1a, 0x45, 0xdf, 0xa3], [0x53, 0xab, 0x84, 0x1f, 0x43, 0xb6, 0x75], [0, 0], [0x86, 0x86], "A_OPUS", [0x1f, 0x43, 0xb6, 0x75], [0x86, 0x85], "V_VP9"),
    );
    expect(sniffChatFileKind(recording)).toBe("other");
  });

  test("an MP4 whose track list is at the end is read from the end", () => {
    expect(sniffChatFileKind(mp4("isom"))).toBe("media_unknown");
    expect(sniffChatFileKind(mp4("isom"), pad(bytes("hdlr", [0, 0, 0, 0, 0, 0, 0, 0], "vide")))).toBe("video");
    expect(sniffChatFileKind(mp4("isom"), pad(bytes("hdlr", [0, 0, 0, 0, 0, 0, 0, 0], "soun")))).toBe("other");
  });

  test("real documents are not mistaken for media", () => {
    expect(sniffChatFileKind(pad(bytes("%PDF-1.7")))).toBe("other");
    expect(sniffChatFileKind(pad(bytes("PK", [3, 4])))).toBe("other");
    expect(sniffChatFileKind(pad(bytes("BMW service record")))).toBe("other");
  });
});

describe("how a chat attachment is checked", () => {
  test("a photo or video renamed as a document or voice note is refused", () => {
    expect(planChatAttachmentCheck({ displayKind: "file", sniffed: "image", claimed: "file" })).toEqual({ action: "wrong_type" });
    expect(planChatAttachmentCheck({ displayKind: "file", sniffed: "video", claimed: "file" })).toEqual({ action: "wrong_type" });
    expect(planChatAttachmentCheck({ displayKind: "audio", sniffed: "video", claimed: "file" })).toEqual({ action: "wrong_type" });
    expect(planChatAttachmentCheck({ displayKind: "audio", sniffed: "image", claimed: "file" })).toEqual({ action: "wrong_type" });
  });

  test("a media file whose tracks cannot be read is never waved through", () => {
    expect(planChatAttachmentCheck({ displayKind: "audio", sniffed: "media_unknown", claimed: "file" })).toEqual({ action: "wrong_type" });
  });

  test("real voice notes and documents pass without a safety check", () => {
    expect(planChatAttachmentCheck({ displayKind: "audio", sniffed: "other", claimed: "file" })).toEqual({ action: "pass" });
    expect(planChatAttachmentCheck({ displayKind: "file", sniffed: "other", claimed: "file" })).toEqual({ action: "pass" });
  });

  test("photos and videos always get the safety check", () => {
    expect(planChatAttachmentCheck({ displayKind: "image", sniffed: "other", claimed: "file" })).toEqual({ action: "classify", as: "image" });
    expect(planChatAttachmentCheck({ displayKind: "video", sniffed: "other", claimed: "file" })).toEqual({ action: "classify", as: "video" });
    expect(planChatAttachmentCheck({ displayKind: "file", sniffed: "image", claimed: "image" })).toEqual({ action: "classify", as: "image" });
    expect(planChatAttachmentCheck({ displayKind: "file", sniffed: "image", claimed: "video" })).toEqual({ action: "wrong_type" });
  });
});
