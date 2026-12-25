// Posts are photos and text only. These browser-safe rules decide which files
// and media types may become, or be shown as, a post. Private chat attachments
// have their own rules in chat-media-policy.ts and are not covered here.

const VIDEO_EXTENSIONS = /\.(mp4|mov|m4v|webm|mkv|avi|3gp)$/i;
const PHOTO_EXTENSIONS = /\.(jpg|jpeg|png|gif|webp|heic|heif)$/i;

type PickedFile = { type: string; name: string };

/** True when the picked file is a video, by its type or its file name. */
export function isVideoPostFile(file: PickedFile): boolean {
  return file.type.startsWith("video/") || VIDEO_EXTENSIONS.test(file.name);
}

/** True only for a photo. A video is refused even when it is named like a photo. */
export function isPhotoPostFile(file: PickedFile): boolean {
  if (isVideoPostFile(file)) return false;
  return file.type.startsWith("image/") || PHOTO_EXTENSIONS.test(file.name);
}

/** The only media type a new post may be published with. */
export function isPublishablePostMediaType(value: unknown): value is "image" {
  return value === "image";
}

/** Video posts are never listed, opened or played. */
export function isShownPostMediaType(value: unknown): boolean {
  return value !== "video";
}
