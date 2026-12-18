/**
 * Server-only clean-up of chat uploads that were never sent. The rules live in
 * `chat-upload-cleanup.ts`; this file only connects them to storage and the
 * database. Nothing here throws: a failed clean-up leaves the files in place.
 */
import {
  discardFailedChatUploads,
  sweepStaleChatUploads,
  type ChatCleanupDeps,
  type ChatCleanupResult,
  type StoredChatFile,
} from "@/lib/chat-upload-cleanup";

const BUCKET = "message-media";
const LIST_LIMIT = 100;

/** Storage and database access for the clean-up rules. */
export async function buildDeps(): Promise<ChatCleanupDeps> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const storage = supabaseAdmin.storage.from(BUCKET);

  const listFolder = async (folder: string): Promise<StoredChatFile[] | null> => {
    const { data, error } = await storage.list(folder, {
      limit: LIST_LIMIT,
      sortBy: { column: "created_at", order: "desc" },
    });
    if (error || !data) return null;
    return data
      .filter((item) => !!item.id)
      .map((item) => ({ path: `${folder}/${item.name}`, createdAt: item.created_at ?? null }));
  };

  return {
    list: async (userId) => {
      const [files, frames] = await Promise.all([listFolder(userId), listFolder(`${userId}/frames`)]);
      if (!files || !frames) return null;
      // Oldest first, so the longest-waiting files are handled first.
      return [...files, ...frames].sort((a, b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? ""));
    },
    attached: async (paths) => {
      const { data, error } = await supabaseAdmin
        .from("messages")
        .select("content")
        .in("content", paths.map((path) => `mm://${path}`));
      if (error || !data) return null;
      return new Set(data.map((row) => String(row.content).slice(5)));
    },
    passed: async (paths) => {
      const { data, error } = await supabaseAdmin.from("message_media_checks").select("path").in("path", paths);
      if (error || !data) return null;
      return new Set(data.map((row) => String(row.path)));
    },
    remove: async (paths) => {
      const { error } = await storage.remove(paths);
      return !error;
    },
  };
}

const report = (what: string, result: ChatCleanupResult) => {
  if (result.status === "removed") console.log(`[chat-upload-cleanup] ${what}: removed ${result.removed.length}`);
  else if (result.status !== "nothing") console.error(`[chat-upload-cleanup] ${what}: ${result.status}`);
};

/** Removes the user's old, unattached uploads. `exclude` protects the file being checked now. */
export async function sweepChatUploads(userId: string, exclude: string[] = []): Promise<ChatCleanupResult> {
  try {
    const result = await sweepStaleChatUploads(await buildDeps(), userId, Date.now(), exclude);
    report("sweep", result);
    return result;
  } catch {
    return { status: "list_failed", removed: [] };
  }
}

/** Removes uploads whose check has just failed and ended. */
export async function discardChatUploads(userId: string, paths: string[]): Promise<ChatCleanupResult> {
  try {
    const result = await discardFailedChatUploads(await buildDeps(), userId, paths);
    report("discard", result);
    return result;
  } catch {
    return { status: "lookup_failed", removed: [] };
  }
}
