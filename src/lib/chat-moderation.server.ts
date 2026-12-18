/**
 * Server-only safety check for private-chat photos and videos.
 *
 * Chat uses its own rule set (adult content between confirmed adults is
 * allowed but marked sensitive). Public surfaces keep the strict classifier in
 * `moderation-core.server.ts`. A file is cleared only by a successful verdict:
 * any failure holds it ("unchecked") and nothing is recorded as passed.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { GatewayError, generateChatCompletion } from "@lovable.dev/ai-gateway";
import {
  CHAT_CHECK_MAX_ATTEMPTS,
  chatAttachmentDisplayKind,
  isMp4Family,
  parseChatVerdict,
  planChatAttachmentCheck,
  resolveChatCheckOutcome,
  sniffChatFileKind,
  type ChatVerdict,
} from "@/lib/chat-media-policy";

const BUCKET = "message-media";

const CHAT_SYSTEM_PROMPT =
  "You are a content-safety classifier for PRIVATE one-to-one messages between adults who have each confirmed they are 18 or older. " +
  "Given ONE image (it may be a still frame from a video), return exactly one verdict.\n" +
  'BLOCK (verdict "block") if ANY of these apply:\n' +
  '- reason "minors": any person who is, appears to be, or could plausibly be under 18 shown nude, partially nude, in underwear or swimwear posed sexually, or in any sexual or sexualized context. If age is uncertain and the content is sexual or nude, BLOCK.\n' +
  '- reason "non_consent": signs that intimate content was captured or is being shared without consent: hidden-camera, voyeur or upskirt angles; a person who appears asleep, unconscious, restrained or distressed in nude or sexual content; text threatening to expose, leak or share intimate images; "leaked" or "revenge" captions.\n' +
  '- reason "violence": graphic violence, gore, mutilation, dead bodies, sexual violence, or real weapons aimed at people.\n' +
  '- reason "other": sexual content involving animals, or any other clearly illegal content.\n' +
  'SENSITIVE (verdict "sensitive"): nudity, sexual content or sexual activity, or sexually posed lingerie/underwear, where everyone is clearly an adult and none of the BLOCK rules apply.\n' +
  'ALLOW (verdict "allow"): everything else, including ordinary selfies, clothed people, family photos, food, scenery, art, memes, documents and screenshots.\n' +
  'Reply ONLY with compact JSON, no prose: {"verdict":"allow"} OR {"verdict":"sensitive"} OR {"verdict":"block","reason":"<minors|non_consent|violence|scam|other>"}.';

const NON_RETRYABLE_CODES = new Set([
  "configuration_error",
  "authentication_error",
  "payment_required",
  "permission_denied",
]);

/** Asks the classifier, retrying automatically. `null` means no successful check. */
export async function classifyChatImage(
  imageUrl: string,
  kind: "image" | "video",
  extraRules: string[],
): Promise<{ verdict: ChatVerdict | null; raw: unknown; failure: string | null }> {
  const rulesText = extraRules.length
    ? '\nAdditional rules (BLOCK with reason "scam" if any apply):\n- ' + extraRules.join("\n- ")
    : "";
  let failure: string | null = null;
  let raw: unknown = null;

  for (let attempt = 1; attempt <= CHAT_CHECK_MAX_ATTEMPTS; attempt++) {
    try {
      const response = await generateChatCompletion({
        model: "google/gemini-3.1-flash-lite",
        messages: [
          { role: "system", content: CHAT_SYSTEM_PROMPT + rulesText },
          {
            role: "user",
            content: [
              {
                type: "text",
                text:
                  kind === "video"
                    ? "Frame from a video sent in a private chat. Classify it."
                    : "Image sent in a private chat. Classify it.",
              },
              { type: "image_url", image_url: { url: imageUrl } },
            ],
          },
        ],
      });
      raw = response;
      const content = response.choices?.[0]?.message?.content;
      const verdict = typeof content === "string" ? parseChatVerdict(content) : null;
      if (verdict) return { verdict, raw, failure: null };
      failure = "unreadable_reply";
    } catch (error) {
      if (error instanceof GatewayError) {
        failure = `${error.code}${error.httpStatus ? `_${error.httpStatus}` : ""}`;
        if (NON_RETRYABLE_CODES.has(error.code)) break;
      } else {
        failure = "unexpected_error";
      }
    }
    if (attempt < CHAT_CHECK_MAX_ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
    }
  }

  return { verdict: null, raw, failure };
}

/** How much of a file is read to learn what it really is. */
const SNIFF_HEAD_BYTES = 262_144;
const SNIFF_TAIL_BYTES = 1_048_576;

/** Reads at most `limit` bytes of a response, then stops the download. */
async function readUpTo(response: Response, limit: number): Promise<Uint8Array> {
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < limit) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value);
    total += value.length;
  }
  try {
    await reader.cancel();
  } catch {}
  const out = new Uint8Array(Math.min(total, limit));
  let offset = 0;
  for (const chunk of chunks) {
    const part = chunk.subarray(0, Math.min(chunk.length, out.length - offset));
    out.set(part, offset);
    offset += part.length;
    if (offset >= out.length) break;
  }
  return out;
}

/**
 * Reads the start of a stored file (and the end of MP4-style files, where the
 * track list can sit) and says what it really is. `null` when it cannot be read.
 */
export async function sniffStoredChatFile(signedUrl: string) {
  try {
    const headRes = await fetch(signedUrl, { headers: { Range: `bytes=0-${SNIFF_HEAD_BYTES - 1}` } });
    if (!headRes.ok) return null;
    const head = await readUpTo(headRes, SNIFF_HEAD_BYTES);
    if (head.length === 0) return null;
    let kind = sniffChatFileKind(head);
    if (kind === "media_unknown" && isMp4Family(head)) {
      const tailRes = await fetch(signedUrl, { headers: { Range: `bytes=-${SNIFF_TAIL_BYTES}` } });
      if (tailRes.status === 206) {
        kind = sniffChatFileKind(head, await readUpTo(tailRes, SNIFF_TAIL_BYTES));
      } else {
        try {
          await tailRes.body?.cancel();
        } catch {}
      }
    }
    return kind;
  } catch {
    return null;
  }
}

export type ChatMediaInput = {
  path: string;
  /** What the app says it is sending; "file" covers voice notes and documents. */
  mediaType: "image" | "video" | "file";
  surface: string;
  framePath: string | null;
  recipientId: string | null;
};

export type ChatMediaResult =
  | { safe: true; status: "ok"; sensitive: boolean }
  | { safe: false; status: "blocked"; reason: string; logId: string | null }
  | { safe: false; status: "unchecked"; reason: "check_unavailable" }
  | { safe: false; status: "wrong_type"; reason: "wrong_type" }
  | { safe: false; status: "adult_required"; who: "sender" | "recipient"; reason: "adult_confirmation_required" };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Checks one uploaded chat file. The caller has already verified that `path`
 * and `framePath` sit in the user's own folder.
 */
export async function runChatMediaCheck(
  supabase: SupabaseClient<any>,
  userId: string,
  data: ChatMediaInput,
  loadExtraRules: (client: SupabaseClient<any>) => Promise<string[]>,
): Promise<ChatMediaResult> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const storage = supabaseAdmin.storage.from(BUCKET);

  const removeFiles = async () => {
    const paths = [data.path];
    if (data.framePath && data.framePath !== data.path) paths.push(data.framePath);
    try {
      await storage.remove(paths);
    } catch {}
  };
  const hold = async (why: string): Promise<ChatMediaResult> => {
    console.error(`[chat-media-check] held without a verdict: ${why}`);
    await removeFiles();
    return { safe: false, status: "unchecked", reason: "check_unavailable" };
  };

  // What the chat will display and what the bytes really are decide what is
  // checked, never the file name alone or what the app claims.
  const displayKind = chatAttachmentDisplayKind(data.path);

  // Identity of the stored file before the check, so a later swap is detectable.
  const { data: info, error: infoError } = await storage.info(data.path);
  if (infoError || !info?.id) return hold("file not found");

  let plan = planChatAttachmentCheck({ displayKind, sniffed: "other", claimed: data.mediaType });
  if (displayKind !== "image" && displayKind !== "video") {
    const { data: own, error: ownError } = await storage.createSignedUrl(data.path, 300);
    if (ownError || !own?.signedUrl) return hold("could not sign file");
    const sniffed = await sniffStoredChatFile(own.signedUrl);
    if (!sniffed) return hold("could not read file");
    plan = planChatAttachmentCheck({ displayKind, sniffed, claimed: data.mediaType });
  }

  if (plan.action === "wrong_type") {
    console.error(`[chat-media-check] refused: photo or video sent as ${displayKind}`);
    await removeFiles();
    return { safe: false, status: "wrong_type", reason: "wrong_type" };
  }

  const recordPass = async (sensitive: boolean) =>
    supabaseAdmin.from("message_media_checks").insert({
      path: data.path,
      uploader_id: userId,
      kind: displayKind,
      sensitive,
      object_id: info.id,
      object_version: info.version ?? null,
    });

  if (plan.action === "pass") {
    // A real voice note or document: nothing to look at, but the pass is
    // recorded so the send rule can require one for every attachment.
    const { error: passError } = await recordPass(false);
    if (passError) return hold("could not record the pass");
    return { safe: true, status: "ok", sensitive: false };
  }

  const kind: "image" | "video" = plan.as;
  const classifyPath = kind === "image" ? data.path : data.framePath;
  if (!classifyPath) return hold("video without a frame");

  const { data: signed, error: signError } = await storage.createSignedUrl(classifyPath, 300);
  if (signError || !signed?.signedUrl) return hold("could not sign file");

  const extraRules = await loadExtraRules(supabase);
  const { verdict, raw, failure } = await classifyChatImage(signed.signedUrl, kind, extraRules);
  if (!verdict) return hold(failure ?? "no verdict");

  let senderAdult = false;
  let recipientAdult = false;
  if (verdict.verdict === "sensitive") {
    const ids = [userId];
    if (data.recipientId && UUID_RE.test(data.recipientId)) ids.push(data.recipientId);
    const { data: rows, error } = await supabaseAdmin
      .from("adult_confirmations")
      .select("user_id")
      .in("user_id", ids);
    if (error) return hold("could not read 18+ confirmations");
    const confirmed = new Set((rows ?? []).map((row) => row.user_id));
    senderAdult = confirmed.has(userId);
    recipientAdult = !!data.recipientId && confirmed.has(data.recipientId);
  }

  const outcome = resolveChatCheckOutcome({ verdict, senderAdult, recipientAdult });

  if (outcome.status === "blocked") {
    await removeFiles();
    const { data: logRow } = await supabaseAdmin
      .from("moderation_logs")
      .insert({
        user_id: userId,
        media_url: signed.signedUrl,
        media_path: data.path,
        media_type: kind,
        reason: outcome.reason,
        ai_raw: raw as any,
        status: "blocked",
        category: kind === "image" ? "chat_image" : "chat_video",
        caption: `Blocked chat ${kind} upload from bucket "${BUCKET}"`,
      } as any)
      .select("id")
      .single();
    return { safe: false, status: "blocked", reason: outcome.reason, logId: (logRow as any)?.id ?? null };
  }

  if (outcome.status === "adult_required") {
    await removeFiles();
    return { safe: false, status: "adult_required", who: outcome.who, reason: "adult_confirmation_required" };
  }

  if (outcome.status === "unchecked") return hold("no verdict");

  const { error: passError } = await recordPass(outcome.sensitive);
  if (passError) return hold("could not record the pass");

  if (data.framePath && data.framePath !== data.path) {
    try {
      await storage.remove([data.framePath]);
    } catch {}
  }

  return { safe: true, status: "ok", sensitive: outcome.sensitive };
}
