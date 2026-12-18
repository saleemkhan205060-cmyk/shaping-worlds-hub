/**
 * Pure rules for removing chat uploads that were never sent. Shared by the
 * server clean-up, the Messages screen and tests; no browser or server APIs.
 *
 * A file is removed only when it is confirmed not attached to any message.
 * Anything uncertain (a failed lookup, an unknown age) is left alone.
 */

/** Files younger than this may still be uploading, being checked or about to be sent. */
export const CHAT_ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;

/**
 * The sweep ignores files uploaded before this moment. Older unattached files
 * are kept until the owner has reviewed them.
 */
export const CHAT_CLEANUP_NOT_BEFORE_MS = Date.parse("2026-12-18T19:00:00Z");

/** Most files one sweep looks at. */
export const CHAT_CLEANUP_MAX_PER_RUN = 50;

export type StoredChatFile = { path: string; createdAt: string | null };

/** True for a file path inside the user's own chat folder. */
export function isOwnChatPath(userId: string, path: string): boolean {
  if (!userId || typeof path !== "string") return false;
  if (!path.startsWith(`${userId}/`) || path.includes("..") || path.endsWith("/")) return false;
  return path.length > userId.length + 1 && path.length <= 500;
}

/**
 * Files old enough to be looked at by the sweep: uploaded after the review
 * cut-off and past the grace period. A file with no readable upload time is
 * never a candidate.
 */
export function staleChatUploads(
  files: StoredChatFile[],
  nowMs: number,
  exclude: readonly string[] = [],
): string[] {
  const out: string[] = [];
  for (const file of files) {
    if (exclude.includes(file.path)) continue;
    const created = file.createdAt ? Date.parse(file.createdAt) : Number.NaN;
    if (!Number.isFinite(created)) continue;
    if (created < CHAT_CLEANUP_NOT_BEFORE_MS) continue;
    if (nowMs - created < CHAT_ORPHAN_GRACE_MS) continue;
    out.push(file.path);
    if (out.length >= CHAT_CLEANUP_MAX_PER_RUN) break;
  }
  return out;
}

/**
 * Did the check request get an answer? Only then is the check known to be
 * over. A dropped connection or a timeout leaves it unknown, so the file is
 * left for the sweep instead of being removed while it may still be checked.
 */
export function checkRequestWasAnswered(error: unknown): boolean {
  if (error instanceof TypeError) return false;
  const name = (error as { name?: unknown } | null)?.name;
  if (name === "AbortError" || name === "TimeoutError" || name === "TypeError") return false;
  return error instanceof Error;
}

export type ChatCleanupDeps = {
  /** The user's stored chat files, or `null` when they could not be listed. */
  list: (userId: string) => Promise<StoredChatFile[] | null>;
  /** Which of these files are attached to a message; `null` when unknown. */
  attached: (paths: string[]) => Promise<Set<string> | null>;
  /** Which of these files have a recorded pass; `null` when unknown. */
  passed: (paths: string[]) => Promise<Set<string> | null>;
  /** Removes the files; `false` when the removal failed. */
  remove: (paths: string[]) => Promise<boolean>;
};

export type ChatCleanupResult = {
  status: "removed" | "nothing" | "list_failed" | "lookup_failed" | "remove_failed";
  removed: string[];
};

const none = (status: ChatCleanupResult["status"]): ChatCleanupResult => ({ status, removed: [] });

async function safely<T>(run: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await run();
  } catch {
    return fallback;
  }
}

/**
 * Removes the user's old uploads that no message uses. Never throws; when
 * anything cannot be confirmed, nothing is removed.
 */
export async function sweepStaleChatUploads(
  deps: ChatCleanupDeps,
  userId: string,
  nowMs: number,
  exclude: readonly string[] = [],
): Promise<ChatCleanupResult> {
  const files = await safely(() => deps.list(userId), null);
  if (!files) return none("list_failed");
  const candidates = staleChatUploads(files, nowMs, exclude).filter((path) => isOwnChatPath(userId, path));
  if (candidates.length === 0) return none("nothing");
  const attached = await safely(() => deps.attached(candidates), null);
  if (!attached) return none("lookup_failed");
  const orphans = candidates.filter((path) => !attached.has(path));
  if (orphans.length === 0) return none("nothing");
  const ok = await safely(() => deps.remove(orphans), false);
  return ok ? { status: "removed", removed: orphans } : none("remove_failed");
}

/**
 * Removes files whose check has just failed, at the uploader's request. A
 * file that is attached to a message or has a recorded pass is kept.
 */
export async function discardFailedChatUploads(
  deps: ChatCleanupDeps,
  userId: string,
  paths: readonly string[],
): Promise<ChatCleanupResult> {
  const own = [...new Set(paths)].filter((path) => isOwnChatPath(userId, path)).slice(0, 4);
  if (own.length === 0) return none("nothing");
  const attached = await safely(() => deps.attached(own), null);
  if (!attached) return none("lookup_failed");
  const passed = await safely(() => deps.passed(own), null);
  if (!passed) return none("lookup_failed");
  const orphans = own.filter((path) => !attached.has(path) && !passed.has(path));
  if (orphans.length === 0) return none("nothing");
  const ok = await safely(() => deps.remove(orphans), false);
  return ok ? { status: "removed", removed: orphans } : none("remove_failed");
}
