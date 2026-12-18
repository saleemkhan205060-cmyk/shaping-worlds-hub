/**
 * Server-only clean-up of post uploads that never became a post. The rules
 * live in `post-upload-cleanup.ts`; this file only connects them to storage
 * and the database. Nothing here throws: a failed clean-up leaves the files.
 */
import {
  discardUnpublishedPostUploads,
  sweepStalePostUploads,
  type PostCleanupDeps,
  type PostCleanupResult,
  type StoredPostFile,
} from "@/lib/post-upload-cleanup";

const LIST_LIMIT = 200;

/** Every place that can show a file from the public bucket. */
const USES: ReadonlyArray<readonly [table: string, column: string]> = [
  ["posts", "media_url"],
  ["posts", "thumbnail_url"],
  ["profiles", "avatar_url"],
  ["profiles", "cover_url"],
  ["marriage_profiles", "marriage_avatar_url"],
  ["marriage_photos", "photo_url"],
  ["market_products", "image_url"],
  ["app_settings", "logo_url"],
  ["app_settings", "banner_url"],
];

export async function buildPostDeps(): Promise<PostCleanupDeps> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const storage = supabaseAdmin.storage.from("media");

  const listFolder = async (folder: string): Promise<StoredPostFile[] | null> => {
    const { data, error } = await storage.list(folder, {
      limit: LIST_LIMIT,
      sortBy: { column: "created_at", order: "asc" },
    });
    if (error || !data) return null;
    return data
      .filter((item) => !!item.id)
      .map((item) => ({ path: `${folder}/${item.name}`, createdAt: item.created_at ?? null }));
  };

  return {
    list: async (userId) => {
      const [files, thumbs] = await Promise.all([listFolder(userId), listFolder(`${userId}/thumbs`)]);
      if (!files || !thumbs) return null;
      return [...files, ...thumbs].sort((a, b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? ""));
    },
    used: async (paths) => {
      const byUrl = new Map<string, string>();
      for (const path of paths) byUrl.set(storage.getPublicUrl(path).data.publicUrl, path);
      const urls = [...byUrl.keys()];
      const used = new Set<string>();
      const answers = await Promise.all(
        USES.map(async ([table, column]) => {
          const { data, error } = await (supabaseAdmin as any).from(table).select(column).in(column, urls);
          if (error || !Array.isArray(data)) return false;
          for (const row of data) {
            const path = byUrl.get(String(row?.[column]));
            if (path) used.add(path);
          }
          return true;
        }),
      );
      return answers.every(Boolean) ? used : null;
    },
    remove: async (paths) => {
      const { error } = await storage.remove(paths);
      return !error;
    },
  };
}

const report = (what: string, result: PostCleanupResult) => {
  if (result.status === "removed") console.log(`[post-upload-cleanup] ${what}: removed ${result.removed.length}`);
  else if (result.status !== "nothing") console.error(`[post-upload-cleanup] ${what}: ${result.status}`);
};

/** Removes the user's old, unused post uploads. `exclude` protects the upload being handled now. */
export async function sweepPostUploads(userId: string, exclude: string[] = []): Promise<PostCleanupResult> {
  try {
    const result = await sweepStalePostUploads(await buildPostDeps(), userId, Date.now(), exclude);
    report("sweep", result);
    return result;
  } catch {
    return { status: "list_failed", removed: [] };
  }
}

/** Removes the files of an upload that was not posted, unless something uses them. */
export async function discardPostUploads(userId: string, paths: string[]): Promise<PostCleanupResult> {
  try {
    const result = await discardUnpublishedPostUploads(await buildPostDeps(), userId, paths);
    report("discard", result);
    return result;
  } catch {
    return { status: "lookup_failed", removed: [] };
  }
}
