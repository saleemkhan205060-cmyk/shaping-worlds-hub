import { describe, expect, test } from "bun:test";
import {
  POST_CLEANUP_NOT_BEFORE_MS,
  POST_UPLOAD_GRACE_MS,
  discardUnpublishedPostUploads,
  isPostUploadPath,
  stalePostUploads,
  sweepStalePostUploads,
  type PostCleanupDeps,
} from "../../src/lib/post-upload-cleanup";

const me = "user-1";
const video = `${me}/1797600000100.mp4`;
const frame = `${me}/thumbs/1797600000200-frame.jpg`;
const thumb = `${me}/thumbs/1797600000300.png`;
const hour = 60 * 60 * 1000;
const uploadedAt = POST_CLEANUP_NOT_BEFORE_MS + hour;
const iso = (ms: number) => new Date(ms).toISOString();

function deps(over: Partial<PostCleanupDeps> & { files?: { path: string; createdAt: string | null }[] } = {}) {
  const removed: string[] = [];
  const d: PostCleanupDeps = {
    list: over.list ?? (async () => over.files ?? []),
    used: over.used ?? (async () => new Set<string>()),
    remove:
      over.remove ??
      (async (paths) => {
        removed.push(...paths);
        return true;
      }),
  };
  return { d, removed };
}

describe("which files count as a post upload", () => {
  test("the video, its still frame and its custom thumbnail", () => {
    for (const path of [video, frame, thumb]) expect(isPostUploadPath(me, path)).toBe(true);
  });
  test("profile, cover, Marriage and other people's files never do", () => {
    for (const path of [
      `${me}/avatar-1797600000100.jpg`,
      `${me}/cover-1797600000100.jpg`,
      `${me}/marriage/marriage-1797600000100.jpg`,
      `${me}/marriage/album/1797600000100.jpg`,
      `${me}/thumbnails/post-1797600000100.jpg`,
      `${me}/thumbs/a/1797600000100.jpg`,
      `${me}/../other/1797600000100.jpg`,
      `other/1797600000100.mp4`,
      `other/thumbs/1797600000100.png`,
    ]) {
      expect(isPostUploadPath(me, path)).toBe(false);
    }
  });
});

describe("removing an upload that was not posted", () => {
  test("unused files are removed", async () => {
    const { d, removed } = deps();
    const result = await discardUnpublishedPostUploads(d, me, [video, frame, thumb]);
    expect(result.status).toBe("removed");
    expect(removed.sort()).toEqual([video, frame, thumb].sort());
  });
  test("a file something uses is kept", async () => {
    const { d, removed } = deps({ used: async () => new Set([video, thumb]) });
    await discardUnpublishedPostUploads(d, me, [video, frame, thumb]);
    expect(removed).toEqual([frame]);
  });
  test("someone else's file and non-upload files are never removed", async () => {
    const { d, removed } = deps();
    const result = await discardUnpublishedPostUploads(d, me, ["other/1797600000100.mp4", `${me}/avatar-1797600000100.jpg`]);
    expect(result.status).toBe("nothing");
    expect(removed).toEqual([]);
  });
  test("if use cannot be looked up, nothing is removed", async () => {
    for (const used of [async () => null, async () => Promise.reject(new Error("down"))]) {
      const { d, removed } = deps({ used: used as PostCleanupDeps["used"] });
      const result = await discardUnpublishedPostUploads(d, me, [video]);
      expect(result.status).toBe("lookup_failed");
      expect(removed).toEqual([]);
    }
  });
  test("a failed removal is reported and never throws", async () => {
    const { d } = deps({ remove: async () => false });
    expect((await discardUnpublishedPostUploads(d, me, [video])).status).toBe("remove_failed");
  });
});

describe("later sweep of uploads whose check got no answer", () => {
  const files = [{ path: video, createdAt: iso(uploadedAt) }, { path: thumb, createdAt: iso(uploadedAt) }];
  test("a recent upload is left alone", async () => {
    const { d, removed } = deps({ files });
    const result = await sweepStalePostUploads(d, me, uploadedAt + POST_UPLOAD_GRACE_MS - 1);
    expect(result.status).toBe("nothing");
    expect(removed).toEqual([]);
  });
  test("after the grace period an unused upload is removed", async () => {
    const { d, removed } = deps({ files });
    await sweepStalePostUploads(d, me, uploadedAt + POST_UPLOAD_GRACE_MS + 1);
    expect(removed.sort()).toEqual([video, thumb].sort());
  });
  test("after the grace period a posted file is kept", async () => {
    const { d, removed } = deps({ files, used: async () => new Set([video]) });
    await sweepStalePostUploads(d, me, uploadedAt + POST_UPLOAD_GRACE_MS + 1);
    expect(removed).toEqual([thumb]);
  });
  test("the upload being handled now is never touched", async () => {
    const { d, removed } = deps({ files });
    await sweepStalePostUploads(d, me, uploadedAt + POST_UPLOAD_GRACE_MS + 1, [video, thumb]);
    expect(removed).toEqual([]);
  });
  test("files from before the cut-off or with no upload time are ignored", () => {
    const now = POST_CLEANUP_NOT_BEFORE_MS + 100 * hour;
    expect(
      stalePostUploads(
        [
          { path: video, createdAt: iso(POST_CLEANUP_NOT_BEFORE_MS - 1) },
          { path: thumb, createdAt: null },
        ],
        now,
      ),
    ).toEqual([]);
  });
  test("if files cannot be listed or looked up, nothing is removed", async () => {
    const a = deps({ list: async () => null });
    expect((await sweepStalePostUploads(a.d, me, uploadedAt + 2 * POST_UPLOAD_GRACE_MS)).status).toBe("list_failed");
    const b = deps({ files, used: async () => null });
    expect((await sweepStalePostUploads(b.d, me, uploadedAt + 2 * POST_UPLOAD_GRACE_MS)).status).toBe("lookup_failed");
    expect(a.removed.concat(b.removed)).toEqual([]);
  });
});
