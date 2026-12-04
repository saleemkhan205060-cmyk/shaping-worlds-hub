import { describe, expect, test } from "bun:test";
import {
  applyPublicFeedRealtimeInsert,
  applyPublicFeedRealtimeUpdate,
  isVisibleInPublicFeed,
  resolveUploadPrivacy,
} from "../../src/lib/post-privacy";

describe("post privacy visibility rules", () => {
  test("excludes private and hidden posts from public feeds", () => {
    expect(isVisibleInPublicFeed({ is_private: false, is_hidden: false })).toBe(true);
    expect(isVisibleInPublicFeed({ is_private: true, is_hidden: false })).toBe(false);
    expect(isVisibleInPublicFeed({ is_private: false, is_hidden: true })).toBe(false);
    expect(isVisibleInPublicFeed({ is_private: true, is_hidden: true })).toBe(false);
  });

  test("honors explicit upload button privacy override over stale state", () => {
    // Clicking bottom Private button while state is still public (false)
    expect(resolveUploadPrivacy(false, true)).toBe(true);
    // Clicking bottom Public button while state is still private (true)
    expect(resolveUploadPrivacy(true, false)).toBe(false);
    // Clicking main Upload button uses current selected visibility
    expect(resolveUploadPrivacy(true)).toBe(true);
    expect(resolveUploadPrivacy(false)).toBe(false);
  });

  test("ignores private or hidden posts arriving via realtime INSERT", () => {
    const existing = [{ id: "p1", is_private: false, is_hidden: false }];
    expect(applyPublicFeedRealtimeInsert(existing, { id: "p2", is_private: true, is_hidden: false })).toEqual(existing);
    expect(applyPublicFeedRealtimeInsert(existing, { id: "p3", is_private: false, is_hidden: true })).toEqual(existing);
    expect(applyPublicFeedRealtimeInsert(existing, { id: "p4", is_private: false, is_hidden: false }).map((p) => p.id)).toEqual(["p4", "p1"]);
  });

  test("immediately removes posts toggled to private or hidden via realtime UPDATE", () => {
    const existing = [
      { id: "p1", is_private: false, is_hidden: false, caption: "Hello" },
      { id: "p2", is_private: false, is_hidden: false, caption: "World" },
    ];
    expect(
      applyPublicFeedRealtimeUpdate(existing, { id: "p1", is_private: true, is_hidden: false, caption: "Hello" }).map((p) => p.id),
    ).toEqual(["p2"]);
    expect(
      applyPublicFeedRealtimeUpdate(existing, { id: "p2", is_private: false, is_hidden: true, caption: "World" }).map((p) => p.id),
    ).toEqual(["p1"]);
    expect(
      applyPublicFeedRealtimeUpdate(existing, { id: "p1", is_private: false, is_hidden: false, caption: "Updated" })[0]?.caption,
    ).toBe("Updated");
  });
});