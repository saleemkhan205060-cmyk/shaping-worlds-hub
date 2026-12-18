/**
 * Pure rules for removing post uploads (photo, video, captured still frame,
 * custom thumbnail) that never became a post. Shared by the server clean-up,
 * the posting screens and tests; no browser or server APIs.
 *
 * A file is removed only when it is in the uploader's own folder and confirmed
 * unused by any post, profile or listing. Anything uncertain is left alone.
 */

/** Files younger than this may still be uploading, being checked or about to be posted. */
export const POST_UPLOAD_GRACE_MS = 24 * 60 * 60 * 1000;

/** The sweep ignores files uploaded before this moment. */
export const POST_CLEANUP_NOT_BEFORE_MS = Date.parse("2026-12-18T20:00:00Z");

/** Most files one sweep looks at. */
export const POST_CLEANUP_MAX_PER_RUN = 50;

export type StoredPostFile = { path: string; createdAt: string | null };

const MEDIA_NAME = /^\d{10,}\.[^/\\]{1,100}$/;
const THUMB_NAME = /^\d{10,}(-frame)?\.[^/\\]{1,100}$/;

/**
 * True only for a file the posting screens create in the user's own folder:
 * the photo or video itself, its captured still frame, or its custom
 * thumbnail. Profile, cover and Marriage photos never match.
 */
export function isPostUploadPath(userId: string, path: string): boolean {
  if (!userId || typeof path !== "string" || path.length > 500) return false;
  if (path.includes("..") || path.includes("\\") || !path.startsWith(`${userId}/`)) return false;
  const rest = path.slice(userId.length + 1);
  if (rest.startsWith("thumbs/")) return THUMB_NAME.test(rest.slice("thumbs/".length));
  return MEDIA_NAME.test(rest);
}

/** Files the sweep may look at: uploaded after the cut-off and past the grace period. */
export function stalePostUploads(files: StoredPostFile[], nowMs: number, exclude: readonly string[] = []): string[] {
  const out: string[] = [];
  for (const file of files) {
    if (exclude.includes(file.path)) continue;
    const created = file.createdAt ? Date.parse(file.createdAt) : Number.NaN;
    if (!Number.isFinite(created)) continue;
    if (created < POST_CLEANUP_NOT_BEFORE_MS) continue;
    if (nowMs - created < POST_UPLOAD_GRACE_MS) continue;
    out.push(file.path);
    if (out.length >= POST_CLEANUP_MAX_PER_RUN) break;
  }
  return out;
}

export type PostCleanupDeps = {
  /** The user's stored post files, or `null` when they could not be listed. */
  list: (userId: string) => Promise<StoredPostFile[] | null>;
  /** Which of these files a post, profile or listing uses; `null` when unknown. */
  used: (paths: string[]) => Promise<Set<string> | null>;
  /** Removes the files; `false` when the removal failed. */
  remove: (paths: string[]) => Promise<boolean>;
};

export type PostCleanupResult = {
  status: "removed" | "nothing" | "list_failed" | "lookup_failed" | "remove_failed";
  removed: string[];
};

const none = (status: PostCleanupResult["status"]): PostCleanupResult => ({ status, removed: [] });

async function safely<T>(run: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await run();
  } catch {
    return fallback;
  }
}

async function removeUnused(deps: PostCleanupDeps, candidates: string[]): Promise<PostCleanupResult> {
  if (candidates.length === 0) return none("nothing");
  const used = await safely(() => deps.used(candidates), null);
  if (!used) return none("lookup_failed");
  const unused = candidates.filter((path) => !used.has(path));
  if (unused.length === 0) return none("nothing");
  const ok = await safely(() => deps.remove(unused), false);
  return ok ? { status: "removed", removed: unused } : none("remove_failed");
}

/** Removes the user's old post uploads that nothing uses. Never throws. */
export async function sweepStalePostUploads(
  deps: PostCleanupDeps,
  userId: string,
  nowMs: number,
  exclude: readonly string[] = [],
): Promise<PostCleanupResult> {
  const files = await safely(() => deps.list(userId), null);
  if (!files) return none("list_failed");
  return removeUnused(
    deps,
    stalePostUploads(files, nowMs, exclude).filter((path) => isPostUploadPath(userId, path)),
  );
}

/** Removes the files of an upload that is known not to have been posted. Never throws. */
export async function discardUnpublishedPostUploads(
  deps: PostCleanupDeps,
  userId: string,
  paths: readonly string[],
): Promise<PostCleanupResult> {
  return removeUnused(
    deps,
    [...new Set(paths)].filter((path) => isPostUploadPath(userId, path)).slice(0, 4),
  );
}
