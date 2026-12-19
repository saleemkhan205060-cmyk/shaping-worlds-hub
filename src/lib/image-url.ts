const PUBLIC_OBJECT_PREFIX = "/storage/v1/object/public/";
const RENDER_IMAGE_PREFIX = "/storage/v1/render/image/public/";

/**
 * Request a resized copy of one of our public Storage images. External image
 * URLs and non-Storage URLs are returned unchanged. The stored original is
 * never modified, and callers can fall back to it if resizing fails.
 */
export function getOptimizedImageUrl(src: string, width: number, height?: number): string {
  try {
    const url = new URL(src);
    const storageOrigin = new URL(import.meta.env.VITE_SUPABASE_URL as string).origin;

    if (url.origin !== storageOrigin || !url.pathname.startsWith(PUBLIC_OBJECT_PREFIX)) {
      return src;
    }

    url.pathname = RENDER_IMAGE_PREFIX + url.pathname.slice(PUBLIC_OBJECT_PREFIX.length);
    url.searchParams.set("width", String(width));
    url.searchParams.set("quality", "80");

    if (height !== undefined) {
      url.searchParams.set("height", String(height));
      url.searchParams.set("resize", "cover");
    }

    return url.toString();
  } catch {
    return src;
  }
}
