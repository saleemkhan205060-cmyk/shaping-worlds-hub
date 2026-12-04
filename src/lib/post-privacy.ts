export interface PostVisibilityFields {
  id: string;
  is_private?: boolean | null;
  is_hidden?: boolean | null;
}

/** Public feeds (Home, Videos, Search) never show private or hidden posts, even to the owner or admins. */
export function isVisibleInPublicFeed(post: Pick<PostVisibilityFields, "is_private" | "is_hidden">): boolean {
  return post.is_private !== true && post.is_hidden !== true;
}

/** Explicit button override wins over component state so quick Public/Private upload buttons never read stale state. */
export function resolveUploadPrivacy(currentIsPrivate: boolean, privacyOverride?: boolean): boolean {
  return typeof privacyOverride === "boolean" ? privacyOverride : currentIsPrivate;
}

/** Apply a Realtime INSERT or UPDATE row to a public feed list while enforcing visibility rules. */
export function applyPublicFeedRealtimeInsert<T extends PostVisibilityFields>(posts: T[], incoming: T): T[] {
  if (!isVisibleInPublicFeed(incoming)) return posts;
  return posts.some((p) => p.id === incoming.id) ? posts : [incoming, ...posts];
}

export function applyPublicFeedRealtimeUpdate<T extends PostVisibilityFields>(posts: T[], updated: T): T[] {
  if (!isVisibleInPublicFeed(updated)) {
    return posts.filter((p) => p.id !== updated.id);
  }
  return posts.map((p) => (p.id === updated.id ? { ...p, ...updated } : p));
}