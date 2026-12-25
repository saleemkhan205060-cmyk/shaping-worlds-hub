import { useState } from "react";
import { getOptimizedImageUrl } from "@/lib/image-url";

type Props = {
  src?: string | null;
  alt?: string;
  className?: string;
  fallback?: string;
};

/**
 * Avatar <img> that gracefully handles broken/blocked sources.
 * - referrerPolicy="no-referrer" prevents Google (lh3.googleusercontent.com),
 *   Facebook, and other CDNs from rejecting hot-linked avatars.
 * - Our Storage images use a resized copy, then the original if that fails.
 * - If both fail we show the user's initial, never a broken-image icon.
 */
export function AvatarImg({ src, alt = "", className, fallback }: Props) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const optimizedSrc = src ? getOptimizedImageUrl(src, 192, 192, 85) : null;
  const useOriginal = !!optimizedSrc && optimizedSrc !== src && failedSrc === optimizedSrc;
  const currentSrc = useOriginal ? src : optimizedSrc;
  const originalFailed = !!src && failedSrc === src;
  const initial = (fallback ?? alt ?? "?").trim().charAt(0).toUpperCase() || "?";

  if (!currentSrc || originalFailed) {
    return (
      <span className={`flex items-center justify-center text-white font-semibold ${className ?? ""}`}>
        {initial}
      </span>
    );
  }

  return (
    <img
      src={currentSrc}
      alt={alt}
      className={className}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailedSrc(currentSrc)}
    />
  );
}
