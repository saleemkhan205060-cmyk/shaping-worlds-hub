// Browser-safe helpers for rejected uploads: no server imports here.

const PUBLIC_MEDIA_MARKER = "/storage/v1/object/public/media/";

/**
 * The storage path of the still frame captured from a video for its safety
 * check, read from the public address the check was given. Returns null unless
 * the address is a captured frame in the caller's own folder, so a rejected
 * upload can never remove anything else.
 */
function ownThumbsPath(userId: string, mediaPath: string, moderationImageUrl: string): string | null {
  let pathname: string;
  try {
    pathname = new URL(moderationImageUrl).pathname;
  } catch {
    return null;
  }
  const at = pathname.indexOf(PUBLIC_MEDIA_MARKER);
  if (at < 0) return null;
  let path: string;
  try {
    path = decodeURIComponent(pathname.slice(at + PUBLIC_MEDIA_MARKER.length));
  } catch {
    return null;
  }
  if (!userId || path.includes("..") || path.includes("\\")) return null;
  if (path === mediaPath) return null;
  if (!path.startsWith(`${userId}/thumbs/`)) return null;
  if (!/^[^/]+$/.test(path.slice(`${userId}/thumbs/`.length))) return null;
  return path;
}

export function capturedFramePath(userId: string, mediaPath: string, moderationImageUrl: string): string | null {
  const path = ownThumbsPath(userId, mediaPath, moderationImageUrl);
  return path && path.endsWith("-frame.jpg") ? path : null;
}

/**
 * The storage path of a thumbnail the user picked for the upload, read from
 * its public address. Null unless it sits in the caller's own thumbnails
 * folder, so an upload that is not published can never remove anything else.
 */
export function uploadedThumbnailPath(userId: string, mediaPath: string, thumbnailUrl: string | null): string | null {
  return thumbnailUrl ? ownThumbsPath(userId, mediaPath, thumbnailUrl) : null;
}

const REASON_SENTENCES: Record<string, string> = {
  nudity: "Nude or sexually suggestive images are not allowed.",
  sexual: "Nude or sexually suggestive images are not allowed.",
  violence: "Violent images are not allowed.",
  gore: "Graphic or gory images are not allowed.",
  weapons: "Images showing weapons are not allowed.",
  hate: "Hateful images are not allowed.",
  drugs: "Images showing drugs are not allowed.",
  self_harm: "Images showing self-harm are not allowed.",
  minors: "Images of children are not allowed.",
};

/** The message shown when a photo is rejected, matching the actual reason. */
export function photoRejectedMessage(reason?: string | null): string {
  const key = String(reason ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  const sentence = REASON_SENTENCES[key];
  if (!sentence) return "Photo rejected by our safety filter. Please choose a different photo.";
  return `Photo rejected by our safety filter (${key.replace(/_/g, " ")}). ${sentence}`;
}
