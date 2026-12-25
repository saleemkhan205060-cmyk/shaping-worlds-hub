import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { TablesUpdate } from "@/integrations/supabase/types";
import { useAuth } from "@/hooks/use-auth";
import { toast } from "sonner";
import { TextPostCard } from "@/components/TextPostCard";
import { useI18n } from "@/lib/i18n";
import {
  BG_PRESETS,
  FONT_PRESETS,
  COLOR_PRESETS,
  SIZE_PRESETS,
  DEFAULT_TEXT_STYLE,
  resolveStyle,
  type TextStyle,
} from "@/components/TextPostStyles";

type Props = {
  postId: string;
  open: boolean;
  onClose: () => void;
  onSaved?: (updates: {
    caption?: string | null;
    title?: string | null;
    text_style?: unknown;
  }) => void;
};

type PostRow = {
  id: string;
  user_id: string;
  media_type: "image" | "video" | "text";
  media_url: string | null;
  caption: string | null;
  title: string | null;
  text_style: unknown;
};

const MAX_TEXT_LEN = 280;

export function EditPostDialog({ postId, open, onClose, onSaved }: Props) {
  const { user } = useAuth();
  const { t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [post, setPost] = useState<PostRow | null>(null);
  const [caption, setCaption] = useState("");
  const [title, setTitle] = useState("");
  const [style, setStyle] = useState<TextStyle>(DEFAULT_TEXT_STYLE);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    supabase
      .from("posts")
      .select("id,user_id,media_type,media_url,caption,title,text_style")
      .eq("id", postId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error || !data) {
          toast.error(t("media.loadPostFailed"));
          onClose();
          return;
        }
        const row = data as PostRow;
        setPost(row);
        setCaption(row.caption ?? "");
        setTitle(row.title ?? "");
        setStyle(resolveStyle(row.text_style));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, postId, onClose]);

  if (!open) return null;

  const isOwner = !!user && !!post && user.id === post.user_id;
  const isText = post?.media_type === "text";

  const handleSave = async () => {
    if (!isOwner || !post) return;
    setSaving(true);
    const updates: TablesUpdate<"posts"> = {
      caption: caption.trim() || null,
      title: title.trim() || null,
    };
    if (isText) {
      updates.text_style = style as never;
    }
    const { error } = await supabase.from("posts").update(updates).eq("id", postId);
    setSaving(false);
    if (error) {
      toast.error(t("media.saveFailed"));
      return;
    }
    toast.success(t("media.postUpdated"));
    onSaved?.({ ...updates, text_style: isText ? style : undefined });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[400] bg-white flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between px-5 pt-5 pb-3 bg-white">
        <button
          onClick={onClose}
          className="text-xl font-semibold text-slate-900 active:opacity-60"
        >
          {t("common.cancel")}
        </button>
        <button
          onClick={handleSave}
          disabled={saving || !isOwner || loading}
          className="text-xl font-semibold text-slate-900 active:opacity-60 disabled:opacity-40"
        >
          {saving ? t("common.saving") : t("common.save")}
        </button>
      </div>

      {loading ? (
        <div className="flex-1 flex items-center justify-center text-sm text-slate-500">
          {t("common.loading")}
        </div>
      ) : !isOwner ? (
        <div className="flex-1 flex items-center justify-center text-sm text-rose-600">
          {t("media.editOwn")}
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto">
          {isText ? (
            <>
              {/* Preview */}
              <div className="px-4 pt-2">
                <div className="rounded-2xl overflow-hidden">
                  <TextPostCard
                    text={caption || t("textPost.preview")}
                    style={style}
                  />
                </div>
                <textarea
                  value={caption}
                  onChange={(e) => setCaption(e.target.value.slice(0, MAX_TEXT_LEN))}
                  rows={2}
                  maxLength={MAX_TEXT_LEN}
                  placeholder={t("textPost.placeholder")}
                  className="mt-3 w-full resize-none rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
                />
                <div className="text-right text-[11px] text-slate-500 mt-1">
                  {caption.length}/{MAX_TEXT_LEN}
                </div>
              </div>

              {/* Controls */}
              <div className="px-5 pb-8 space-y-5">
                <Section label={t("textStyle.background")}>
                  <div className="flex gap-3 overflow-x-auto pb-1">
                    {BG_PRESETS.map((b) => (
                      <button
                        key={b.id}
                        onClick={() => setStyle((s) => ({ ...s, bgId: b.id }))}
                        className={`shrink-0 h-11 w-11 rounded-full border-2 ${b.className} ${
                          style.bgId === b.id
                            ? "border-indigo-600 ring-2 ring-indigo-200"
                            : "border-white shadow"
                        }`}
                        aria-label={t(`textStyle.background.${b.id}`)}
                      />
                    ))}
                  </div>
                </Section>

                <Section label={t("textStyle.color")}>
                  <div className="flex gap-3 overflow-x-auto pb-1">
                    {COLOR_PRESETS.map((c) => (
                      <button
                        key={c.id}
                        onClick={() => setStyle((s) => ({ ...s, colorId: c.id }))}
                        className={`shrink-0 h-10 w-10 rounded-full border-2 ${c.swatch} ${
                          style.colorId === c.id
                            ? "border-indigo-600 ring-2 ring-indigo-200"
                            : "border-slate-200"
                        }`}
                        aria-label={t(`textStyle.color.${c.id}`)}
                      />
                    ))}
                  </div>
                </Section>

                <Section label={t("textStyle.font")}>
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {FONT_PRESETS.map((f) => (
                      <button
                        key={f.id}
                        onClick={() => setStyle((s) => ({ ...s, fontId: f.id }))}
                        className={`shrink-0 px-4 py-2 rounded-full text-sm border ${f.className} ${
                          style.fontId === f.id
                            ? "bg-indigo-600 text-white border-indigo-600"
                            : "bg-white text-slate-700 border-slate-200"
                        }`}
                      >
                        {t(`textStyle.font.${f.id}`)}
                      </button>
                    ))}
                  </div>
                </Section>

                <Section label={t("textStyle.size")}>
                  <div className="flex gap-2">
                    {SIZE_PRESETS.map((z) => (
                      <button
                        key={z.id}
                        onClick={() => setStyle((s) => ({ ...s, sizeId: z.id }))}
                        className={`h-10 w-10 rounded-full text-sm font-semibold border ${
                          style.sizeId === z.id
                            ? "bg-indigo-600 text-white border-indigo-600"
                            : "bg-white text-slate-700 border-slate-200"
                        }`}
                      >
                        {t(`textStyle.size.${z.id}`)}
                      </button>
                    ))}
                  </div>
                </Section>

                <Section label={t("textStyle.align")}>
                  <div className="flex gap-2">
                    {(["left", "center", "right"] as const).map((a) => (
                      <button
                        key={t(`textStyle.align.${a}`)}
                        onClick={() => setStyle((s) => ({ ...s, align: a }))}
                        className={`flex-1 px-3 py-2 rounded-full text-sm font-medium border capitalize ${
                          style.align === a
                            ? "bg-indigo-600 text-white border-indigo-600"
                            : "bg-white text-slate-700 border-slate-200"
                        }`}
                      >
                        {t(`textStyle.align.${a}`)}
                      </button>
                    ))}
                  </div>
                </Section>
              </div>
            </>
          ) : (
            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  {t("media.title")}
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={t("media.addTitle")}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  {t("media.caption")}
                </label>
                <textarea
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  rows={4}
                  placeholder={t("media.writeCaption")}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-none"
                />
              </div>

            </div>
          )}
        </div>
      )}

    </div>
  );
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
        {label}
      </p>
      {children}
    </div>
  );
}
