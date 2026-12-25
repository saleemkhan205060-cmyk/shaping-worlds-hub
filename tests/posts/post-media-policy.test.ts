import { describe, expect, test } from "bun:test";
import {
  isPhotoPostFile,
  isPublishablePostMediaType,
  isShownPostMediaType,
  isVideoPostFile,
} from "../../src/lib/post-media-policy";

describe("posts are photos and text only", () => {
  test("a picked photo is accepted", () => {
    expect(isPhotoPostFile({ type: "image/jpeg", name: "photo-1.jpg" })).toBe(true);
    expect(isPhotoPostFile({ type: "", name: "IMG_0001.HEIC" })).toBe(true);
  });

  test("a picked or recorded video is refused", () => {
    expect(isPhotoPostFile({ type: "video/mp4", name: "clip.mp4" })).toBe(false);
    expect(isPhotoPostFile({ type: "video/webm;codecs=vp9,opus", name: "video-1.webm" })).toBe(false);
    expect(isPhotoPostFile({ type: "", name: "clip.MOV" })).toBe(false);
    expect(isVideoPostFile({ type: "video/mp4", name: "clip.mp4" })).toBe(true);
  });

  test("a video named like a photo is still refused", () => {
    expect(isPhotoPostFile({ type: "video/mp4", name: "holiday.jpg" })).toBe(false);
    expect(isPhotoPostFile({ type: "image/jpeg", name: "holiday.mp4" })).toBe(false);
  });

  test("other files are refused", () => {
    expect(isPhotoPostFile({ type: "application/pdf", name: "file.pdf" })).toBe(false);
  });

  test("only a photo can be published as a media post", () => {
    expect(isPublishablePostMediaType("image")).toBe(true);
    expect(isPublishablePostMediaType("video")).toBe(false);
    expect(isPublishablePostMediaType("text")).toBe(false);
    expect(isPublishablePostMediaType(undefined)).toBe(false);
  });

  test("video posts are never shown; photos and text are", () => {
    expect(isShownPostMediaType("video")).toBe(false);
    expect(isShownPostMediaType("image")).toBe(true);
    expect(isShownPostMediaType("text")).toBe(true);
  });
});
