import { supabase } from "@/integrations/supabase/client";
import { isNativeShell } from "@/lib/native-plugins";
import { PUBLISHED_ORIGIN } from "@/lib/oauth-origin";
import { discardChatUpload, discardPostUpload, moderateUploadedMedia, publishPost } from "@/lib/moderate.functions";
import { checkRequestWasAnswered } from "@/lib/chat-upload-cleanup";

export type ModerationSurface =
  | "avatar"
  | "cover"
  | "chat_image"
  | "chat_video"
  | "comment_image"
  | "thumbnail"
  | "other";

async function callNative(payload: Record<string, unknown>) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("You must be signed in");
  const res = await fetch(`${PUBLISHED_ORIGIN}/api/public/moderate`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error((json as any)?.error ?? "Moderation failed");
  return json as any;
}

/** Publish a feed post through moderation (works on web and inside the native shell). */
export async function publishModeratedPost(data: Parameters<typeof publishPost>[0] extends never ? any : any) {
  if (isNativeShell()) return callNative({ action: "publish", ...data });
  return (await publishPost({ data })) as any;
}

/**
 * Screen an already-uploaded file (profile photo, cover, thumbnail, chat media).
 * Returns `{ safe: false, reason }` when the file was rejected — the file is
 * deleted server-side, so callers must NOT persist its URL in that case.
 */
export async function moderateMedia(input: {
  bucket: "media" | "message-media";
  path: string;
  /** "file" is chat only: voice notes and documents. */
  mediaType: "image" | "video" | "file";
  surface: ModerationSurface;
  framePath?: string | null;
  /** Chat only: the person the file is being sent to. */
  recipientId?: string | null;
}): Promise<{
  safe: boolean;
  reason?: string;
  /** Chat only. Absent on other surfaces. */
  status?: "ok" | "blocked" | "unchecked" | "adult_required" | "wrong_type";
  sensitive?: boolean;
  who?: "sender" | "recipient";
}> {
  if (isNativeShell()) return callNative({ action: "media", ...input });
  return (await moderateUploadedMedia({ data: input as any })) as any;
}

/**
 * Chat only: asks the server to remove uploads whose check failed. Call it
 * only when the check request was answered (`checkRequestWasAnswered`), so a
 * file that may still be checked is never removed. Never throws.
 */
export async function discardFailedChatUpload(paths: string[]): Promise<void> {
  try {
    if (isNativeShell()) await callNative({ action: "discard", paths });
    else await discardChatUpload({ data: { paths } });
  } catch {}
}

/**
 * Posting screens: asks the server to remove the files of an upload that did
 * not become a post. `checkRequested` says whether the safety check was asked
 * for; when it was and got no answer, the check may still be running, so the
 * files are left for the server's later sweep. Never throws.
 */
export async function discardUnpublishedPostUpload(
  paths: string[],
  failure: { checkRequested: boolean; error: unknown },
): Promise<void> {
  if (paths.length === 0) return;
  if (failure.checkRequested && !checkRequestWasAnswered(failure.error)) return;
  try {
    if (isNativeShell()) await callNative({ action: "discardPost", paths });
    else await discardPostUpload({ data: { paths } });
  } catch {}
}

/** Friendly warning shown to the user when their upload is rejected. */
export function moderationWarning(reason?: string) {
  return `This ${"file"} was rejected by our safety filter${reason ? ` (${reason})` : ""}. Sexy, nude or otherwise inappropriate content is not allowed. Please choose a different photo or video.`;
}
