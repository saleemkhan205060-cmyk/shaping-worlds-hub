import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Layout } from "../components/Layout";
import { UploadCloud, Loader2, Image as ImageIcon, X, Camera, FolderOpen, MoreVertical, Globe2, Lock, Users, Check, ChevronDown } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { uploadToStorage } from "@/lib/resumable-upload";
import { Progress } from "@/components/ui/progress";
import { CameraCapture } from "@/components/CameraCapture";
import { discardUnpublishedPostUpload, publishModeratedPost } from "@/lib/moderation-bridge";
import { resolveUploadPrivacy } from "@/lib/post-privacy";
import { isPhotoPostFile } from "@/lib/post-media-policy";
import { useI18n } from "@/lib/i18n";
import { UPLOAD_CATEGORY_KEYS } from "@/lib/upload-localization";


export const Route = createFileRoute("/upload")({
  head: () => ({ meta: [
    { title: "Upload photos | VIP Life" },
    { name: "description", content: "Share photos with the VIP Life community." },
    { property: "og:title", content: "Upload photos | VIP Life" },
    { property: "og:description", content: "Share photos with the VIP Life community." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: UploadPage,
});


const CATEGORIES = Object.keys(UPLOAD_CATEGORY_KEYS) as Array<keyof typeof UPLOAD_CATEGORY_KEYS>;
const MAX_BYTES = 500 * 1024 * 1024; // 500MB

function UploadPage() {
  const { t } = useI18n();
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [mounted, setMounted] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [caption, setCaption] = useState("");
  const [category, setCategory] = useState("For You");
  const [visibility, setVisibility] = useState<"public" | "private">("public");
  const [visibilityOpen, setVisibilityOpen] = useState(false);
  const isPrivate = visibility === "private";
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [showCamera, setShowCamera] = useState(false)
  const [detailsMenuOpen, setDetailsMenuOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const galleryImgRef = useRef<HTMLInputElement>(null);
  const cameraPhotoRef = useRef<HTMLInputElement>(null);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (mounted && !loading && !user) navigate({ to: "/auth" });
  }, [mounted, user, loading, navigate]);

  useEffect(() => {
    if (!file) { setPreview(null); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const onPick = (f: File | null) => {
    if (!f) return;
    // Posts are photos only: a picked or recorded video is refused here.
    if (!isPhotoPostFile(f)) {
      toast.error(t("media.pickImage"));
      return;
    }
    if (f.size > MAX_BYTES) {
      toast.error(t("upload.fileTooLarge"));
      return;
    }
    setFile(f);
  };


  const handleUpload = async (privacyOverride?: boolean) => {
    if (!user || !file) return;
    const effectiveIsPrivate = resolveUploadPrivacy(isPrivate, privacyOverride);
    setUploading(true);
    setProgress(0);
    // Files stored for this upload, removed again if it does not become a post.
    const stored: string[] = [];
    let checkRequested = false;
    try {
      // Upload the photo
      const ext = file.name.split(".").pop() || "bin";
      const mediaPath = `${user.id}/${Date.now()}.${ext}`;
      await uploadToStorage({
        bucket: "media",
        path: mediaPath,
        file,
        onProgress: (pct) => setProgress(pct),
      });
      stored.push(mediaPath);

      // The safety check looks at the photo itself.
      const moderationImageUrl = supabase.storage.from("media").getPublicUrl(mediaPath).data.publicUrl;

      const publishData = {
        mediaPath,
        mediaType: "image" as const,
        moderationImageUrl,
        title: title.trim() || null,
        caption: caption.trim() || null,
        category,
        isPrivate: effectiveIsPrivate,
        thumbnailUrl: null,
        thumbnailTitle: null,
      };

      // One moderated path for web and native: the native shell posts to
      // /api/public/moderate, the web app calls the server function.
      checkRequested = true;
      const result = await publishModeratedPost(publishData);

      if (!result.published) {
        toast.error(
          result.rejected === "thumbnail"
            ? t("media.thumbnailRejected", { reason: result.reason })
            : t("upload.imageBlocked", { reason: result.reason }),
          { duration: 6000 },
        );
        return;
      }

      toast.success(t("upload.success"));
      if (effectiveIsPrivate) {
        navigate({ to: "/u/$id", params: { id: user.id } });
      } else {
        navigate({ to: "/" });
      }
    } catch (e) {
      console.error(e);
      void discardUnpublishedPostUpload(stored, { checkRequested, error: e });
      toast.error(t("upload.failed"));
    } finally {
      setUploading(false);
    }
  };



  if (!mounted || loading || !user) {
    return (
      <Layout>
        <div className="flex items-center justify-center py-20 text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin mr-2" /> {t("common.loading")}
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      {showCamera && (
        <CameraCapture
          onClose={() => setShowCamera(false)}
          onPickGallery={() => { setShowCamera(false); galleryImgRef.current?.click(); }}
          onCapture={(f) => { setShowCamera(false); onPick(f); }}
        />
      )}
      <div className="min-h-screen bg-white">
      <div className="w-full max-w-2xl mx-auto px-3 sm:px-5 pt-3 pb-6">
        <div className="flex items-start justify-between mb-5">
          <div>
            <h1 className="text-2xl font-extrabold mb-1">{t("common.upload")}</h1>
          </div>
          <button
            onClick={() => { if (window.history.length > 1) window.history.back(); else navigate({ to: "/" }); }}
            disabled={uploading}
            aria-label={t("common.close")}
            className="shrink-0 h-9 w-9 rounded-full border border-slate-200 bg-white text-slate-600 flex items-center justify-center hover:bg-slate-50 active:scale-95 disabled:opacity-50 transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="w-full bg-white rounded-3xl border border-slate-200 p-4 sm:p-6 space-y-4 shadow-sm">
          {!file ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={() => galleryImgRef.current?.click()}
                  className="border-2 border-dashed border-slate-300 rounded-xl py-8 flex flex-col items-center justify-center text-slate-600 hover:border-indigo-400 hover:bg-indigo-50/30 transition"
                >
                  <svg viewBox="0 0 48 48" className="h-16 w-16 mb-2" fill="none">
                  <path d="M3 13C3 9.7 5.7 7 9 7h10l5 5h15c3.3 0 6 2.7 6 6v19c0 3.3-2.7 6-6 6H9c-3.3 0-6-2.7-6-6V13Z" fill="#008C45"/>
                  <path d="M5 37 11 20c.8-2.5 2.7-4 5.5-4H44L35 39c-.8 2-2.5 3-5 3H9c-3 0-5-2-4-5Z" fill="#008C45"/>
                   <path d="M5 37 11 20c.8-2.5 2.7-4 5.5-4H44" stroke="white" strokeWidth="2.5" strokeLinecap="round"/>
                    </svg>
                  <span className="font-semibold text-slate-700 text-sm">{t("upload.gallery")}</span>
                </button>
                <button
                  onClick={() => setShowCamera(true)}
                  className="border-2 border-dashed border-slate-300 rounded-xl py-8 flex flex-col items-center justify-center text-slate-600 hover:border-rose-400 hover:bg-rose-50/30 transition"
                >
                  <Camera className="h-12 w-12 mb-2 text-[#008C45] fill-[#008C45] [&_circle]:fill-none [&_circle]:stroke-white" />
                  <span className="font-semibold text-slate-700 text-sm">{t("upload.openCamera")}</span>
                </button>
              </div>
              <button
                onClick={() => galleryImgRef.current?.click()}
                className="w-full border border-slate-200 rounded-xl py-3 flex items-center justify-center gap-2 text-slate-600 hover:bg-slate-50 transition text-sm font-medium"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none">
                <rect x="2" y="2" width="20" height="20" rx="4" fill="#008C45" />
               <circle cx="8" cy="8" r="2.2" fill="white" />
               <path d="M3 18 9 12l4 4 3-3 5 5" fill="white" />
               </svg>
                {t("upload.choosePhoto")}
              </button>
            </div>
          ) : (
            <div className="relative rounded-xl overflow-hidden bg-black min-h-[240px] flex items-center justify-center">
              <img src={preview ?? undefined} alt={t("common.preview")} className="w-full max-h-80 object-contain" />
              <button
                onClick={() => setFile(null)}
                className="absolute top-2 right-2 h-8 w-8 rounded-full bg-black/60 text-white flex items-center justify-center"
                aria-label={t("common.remove")}
              >
                <X className="h-4 w-4" />
              </button>
              {/* Caption and category for the photo */}
              <button
                onClick={() => setDetailsMenuOpen(true)}
                className="absolute top-2 right-12 h-8 w-8 rounded-full bg-black/60 text-white flex items-center justify-center active:scale-95"
                aria-label={t("common.moreOptions")}
              >
                <MoreVertical className="h-4 w-4" />
              </button>
              <div className="absolute bottom-2 left-2 inline-flex items-center gap-1 bg-black/60 text-white text-xs px-2 py-1 rounded">
                <ImageIcon className="h-3 w-3" />
                {(file.size / (1024 * 1024)).toFixed(1)} MB
              </div>
            </div>
          )}

          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => onPick(e.target.files?.[0] ?? null)}
          />
          <input
            ref={galleryImgRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
            const f = e.target.files?.[0] ?? null;
            e.currentTarget.value = "";
           onPick(f);
      }}
          />
          <input
            ref={cameraPhotoRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => onPick(e.target.files?.[0] ?? null)}
          />

          <div>
            <label className="text-sm font-medium text-slate-700">{t("media.title")}</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={80}
              placeholder={t("media.addTitle")}
              className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:border-indigo-400"
            />
          </div>

          {uploading && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>{t("common.uploading")}</span>
                <span className="font-semibold tabular-nums">{progress}%</span>
              </div>
              <Progress value={progress} className="h-2" />
            </div>
          )}

          <div className="pt-1 space-y-3">
            <div>
              <button
                type="button"
                onClick={() => setVisibilityOpen(true)}
                disabled={uploading}
                className="w-full flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3.5 transition active:bg-slate-50 disabled:opacity-50"
              >
                <div className="flex items-center gap-2">
                  {(() => {
                    const Icon = visibility === "private" ? Lock : Globe2;
                    return <Icon className="h-4 w-4 text-slate-500" />;
                  })()}
                  <span className="text-sm font-semibold text-slate-800 capitalize">{visibility === "private" ? t("privacy.private") : t("privacy.public")}</span>
                </div>
                <ChevronDown className="h-4 w-4 text-slate-400" />
              </button>

              {visibilityOpen && (
                <div
                  className="fixed inset-0 z-[300] bg-black/40 flex items-end sm:items-center justify-center"
                  onClick={() => setVisibilityOpen(false)}
                >
                  <div
                    className="w-full sm:w-80 bg-white rounded-t-2xl sm:rounded-2xl overflow-hidden shadow-xl"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="px-5 py-3 border-b border-slate-100">
                      <p className="text-sm font-bold text-slate-800">{t("upload.visibility")}</p>
                    </div>
                    {([
                      { key: "public", label: t("privacy.public"), Icon: Globe2, hint: t("upload.anyone") },
                      { key: "private", label: t("privacy.private"), Icon: Lock, hint: t("upload.onlyYou") },
                    ] as const).map(({ key, label, Icon, hint }) => {
                      const active = visibility === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => { setVisibility(key); setVisibilityOpen(false); }}
                          className="w-full flex items-center justify-between px-5 py-3.5 text-left border-b border-slate-100 last:border-b-0 active:bg-slate-50 transition"
                        >
                          <div className="flex items-center gap-3">
                            <div className={`h-9 w-9 rounded-full flex items-center justify-center ${active ? "bg-indigo-50 text-indigo-600" : "bg-slate-100 text-slate-500"}`}>
                              <Icon className="h-4 w-4" />
                            </div>
                            <div>
                              <p className={`text-sm font-semibold ${active ? "text-indigo-700" : "text-slate-800"}`}>{label}</p>
                              <p className="text-xs text-slate-500">{hint}</p>
                            </div>
                          </div>
                          {active && (
                            <span className="h-5 w-5 rounded-full bg-indigo-600 text-white flex items-center justify-center">
                              <Check className="h-3 w-3" strokeWidth={3} />
                            </span>
                          )}
                        </button>
                      );
                    })}
                    <button
                      onClick={() => setVisibilityOpen(false)}
                      className="w-full py-3.5 text-sm font-semibold text-slate-600 border-t border-slate-100 active:bg-slate-50"
                    >
                      {t("common.cancel")}
                    </button>
                  </div>
                </div>
              )}
            </div>

            <button
              onClick={() => handleUpload()}
              disabled={!file || uploading}
             className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-[#057543] px-5 py-3.5 text-sm font-bold text-white shadow-lg shadow-green-400/30 hover:bg-[#046238] disabled:opacity-50 disabled:shadow-none transition active:scale-[0.99]"
            >
              {uploading ? (
                <><Loader2 className="h-4 w-4 animate-spin" /> {t("upload.progress", { progress })}</>
              ) : (
                <><UploadCloud className="h-5 w-5" /> {t("common.upload")} </>
              )}
            </button>
          </div>



        </div>
      </div>
      </div>

      {detailsMenuOpen && (
        <div
          className="fixed inset-0 z-[300] bg-black/60 flex items-end sm:items-center justify-center"
          onClick={() => setDetailsMenuOpen(false)}
        >
          <div
            className="w-full sm:w-80 bg-white rounded-t-2xl sm:rounded-2xl overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="border-b border-slate-100 px-5 py-4 space-y-4">
              <div>
                <label className="text-xs font-bold uppercase tracking-wide text-slate-400">{t("media.caption")}</label>
                <textarea
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  maxLength={120}
                  rows={3}
                  placeholder={t("upload.captionPlaceholder")}
                  className="mt-2 w-full resize-none rounded-xl border border-slate-200 bg-[#003D25] px-3 py-2 text-sm text-white outline-none placeholder:text-white/40 focus:border-indigo-400"
                />
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-400">{t("upload.category")}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {CATEGORIES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCategory(c)}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold transition ${
                        category === c ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600 active:bg-slate-200"
                      }`}
                    >
                      {t(UPLOAD_CATEGORY_KEYS[c])}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <button
              onClick={() => setDetailsMenuOpen(false)}
              className="w-full py-3 text-sm font-semibold text-slate-600 active:bg-slate-50"
            >
              {t("common.close")}
            </button>
          </div>
        </div>
      )}
    </Layout>
  );
}
