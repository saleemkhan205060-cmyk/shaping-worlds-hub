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
