import { describe, expect, test } from "bun:test";
import { capturedFramePath, photoRejectedMessage, uploadedThumbnailPath } from "../../src/lib/moderation-reasons";
import { uploadEnglish as en } from "../../src/lib/locales/upload-en";
import { uploadUrdu as ur } from "../../src/lib/locales/upload-ur";
import { uploadSwedish as sv } from "../../src/lib/locales/upload-sv";
import { profileEnglish } from "../../src/lib/locales/profile-en";
import { profileUrdu } from "../../src/lib/locales/profile-ur";
import { profileSwedish } from "../../src/lib/locales/profile-sv";

const base = "https://x.supabase.co/storage/v1/object/public/media/";
const me = "user-1";
const video = `${me}/100.mp4`;

describe("still frame of a rejected video", () => {
  test("the caller's captured frame is found for removal", () => {
    expect(capturedFramePath(me, video, `${base}${me}/thumbs/200-frame.jpg`)).toBe(`${me}/thumbs/200-frame.jpg`);
  });
  test("nothing else can be removed", () => {
    expect(capturedFramePath(me, video, `${base}${video}`)).toBeNull();
    expect(capturedFramePath(me, video, `${base}other/thumbs/200-frame.jpg`)).toBeNull();
    expect(capturedFramePath(me, video, `${base}${me}/thumbs/200.jpg`)).toBeNull();
    expect(capturedFramePath(me, video, `${base}${me}/marriage/200-frame.jpg`)).toBeNull();
    expect(capturedFramePath(me, video, `${base}${me}/thumbs/a/200-frame.jpg`)).toBeNull();
    expect(capturedFramePath(me, video, `${base}${me}/thumbs/%2E%2E/x-frame.jpg`)).toBeNull();
    expect(capturedFramePath(me, video, `https://evil.example/${me}/thumbs/200-frame.jpg`)).toBeNull();
    expect(capturedFramePath(me, video, "not a url")).toBeNull();
  });
});

describe("rejected photo message", () => {
  test("the message names the actual reason", () => {
    expect(photoRejectedMessage("drugs")).toBe(
      "Photo rejected by our safety filter (drugs). Images showing drugs are not allowed.",
    );
    expect(photoRejectedMessage("weapons")).toContain("weapons are not allowed");
    expect(photoRejectedMessage("self_harm")).toContain("(self harm)");
    expect(photoRejectedMessage("nudity")).toContain("Nude or sexually suggestive images are not allowed.");
  });
  test("nudity is not blamed for other reasons", () => {
    for (const reason of ["drugs", "violence", "gore", "weapons", "hate", "self_harm", "minors", "other", "gateway_error_500", undefined]) {
      expect(photoRejectedMessage(reason)).not.toContain("Nude");
    }
    expect(photoRejectedMessage("gateway_error_500")).not.toContain("gateway");
  });
});

describe("rejected upload wording", () => {
  test("it does not claim the file is kept for review", () => {
    for (const key of ["upload.imageBlocked", "upload.videoBlocked"] as const) {
      expect(en[key]).not.toMatch(/review|notified|approved/i);
      expect(en[key]).toContain("{reason}");
      expect(sv[key]).not.toMatch(/granskning|godkänns/i);
      expect(sv[key]).toContain("{reason}");
      expect(ur[key]).not.toMatch(/جائزے|منظوری/);
      expect(ur[key]).toContain("{reason}");
    }
  });
});

describe("custom thumbnail of an upload that is not published", () => {
  test("the caller's own thumbnail is found for removal", () => {
    expect(uploadedThumbnailPath(me, video, `${base}${me}/thumbs/300.png`)).toBe(`${me}/thumbs/300.png`);
  });
  test("nothing else can be removed", () => {
    expect(uploadedThumbnailPath(me, video, null)).toBeNull();
    expect(uploadedThumbnailPath(me, video, `${base}${video}`)).toBeNull();
    expect(uploadedThumbnailPath(me, video, `${base}other/thumbs/300.png`)).toBeNull();
    expect(uploadedThumbnailPath(me, video, `${base}${me}/300.png`)).toBeNull();
    expect(uploadedThumbnailPath(me, video, `${base}${me}/marriage/300.png`)).toBeNull();
    expect(uploadedThumbnailPath(me, video, `${base}${me}/thumbs/%2E%2E/300.png`)).toBeNull();
    expect(uploadedThumbnailPath(me, video, `https://evil.example/${me}/thumbs/300.png`)).toBeNull();
  });
});

describe("rejected profile and cover photo wording", () => {
  test("it shows the reason and does not blame nudity", () => {
    for (const key of ["profile.coverRejected", "profile.avatarRejected"] as const) {
      expect(profileEnglish[key]).toContain("{reason}");
      expect(profileEnglish[key]).not.toMatch(/nude|sexual/i);
      expect(profileSwedish[key]).toContain("{reason}");
      expect(profileSwedish[key]).not.toMatch(/naken|sexuell/i);
      expect(profileUrdu[key]).toContain("{reason}");
      expect(profileUrdu[key]).not.toMatch(/ننگی|جنسی/);
    }
  });
});
