import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useHistoryBackClose } from "@/hooks/use-history-back-close";
import { Layout } from "../components/Layout";
import { UploadCloud, Loader2, Image as ImageIcon, Video as VideoIcon, X, Camera, FolderOpen, Film, MoreVertical, Upload, Globe2, Lock, Users, Check, ChevronDown } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { uploadToStorage } from "@/lib/resumable-upload";
import { Progress } from "@/components/ui/progress";
import { CameraCapture } from "@/components/CameraCapture";
import { VideoThumbnailPicker } from "@/components/VideoThumbnailPicker";
import { FullscreenVideoEditor } from "@/components/FullscreenVideoEditor";
import { publishModeratedPost } from "@/lib/moderation-bridge";
import { resolveUploadPrivacy } from "@/lib/post-privacy";
import { useI18n } from "@/lib/i18n";
import { UPLOAD_CATEGORY_KEYS } from "@/lib/upload-localization";


export const Route = createFileRoute("/upload")({
  head: () => ({ meta: [
    { title: "Upload photos and videos | VIP Life" },
    { name: "description", content: "Share photos and videos with the VIP Life community." },
    { property: "og:title", content: "Upload photos and videos | VIP Life" },
    { property: "og:description", content: "Share photos and videos with the VIP Life community." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: UploadPage,
});

// Capture a still frame from a video File as a JPEG Blob (client-side, for moderation).
// Returns null when no real frame can be decoded, or when the captured frame is
// completely black, so a black JPEG is never saved as thumbnail_url.
async function captureVideoFrame(file: File): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      const url = URL.createObjectURL(file);
      const v = document.createElement("video");
      v.muted = true;
      v.playsInline = true;
      v.preload = "auto";
      v.src = url;
      const cleanup = () => { try { URL.revokeObjectURL(url); } catch {} };
      const fail = () => { resolve(null); cleanup(); };
      // True when every sampled pixel of the canvas is (near-)black.
      const isBlackFrame = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
        try {
          const data = ctx.getImageData(0, 0, w, h).data;
          const step = 16 * 4; // sample every 16th pixel
          for (let i = 0; i < data.length; i += step) {
            if ((data[i] ?? 0) > 12 || (data[i + 1] ?? 0) > 12 || (data[i + 2] ?? 0) > 12) return false;
          }
          return true;
        } catch { return false; }
      };
      v.onloadedmetadata = () => {
        const target = Math.min(1, Math.max(0.1, (v.duration || 2) * 0.25));
        try { v.currentTime = target; } catch { fail(); }
      };
      v.onseeked = () => {
        try {
          // Wait until a real frame is decoded before drawing.
          if (v.readyState < 2 || !v.videoWidth || !v.videoHeight) { fail(); return; }
          const c = document.createElement("canvas");
          const w = v.videoWidth;
          const h = v.videoHeight;
          const scale = Math.min(1, 512 / Math.max(w, h));
          c.width = Math.max(1, Math.round(w * scale));
          c.height = Math.max(1, Math.round(h * scale));
          const ctx = c.getContext("2d");
          if (!ctx) { fail(); return; }
          ctx.drawImage(v, 0, 0, c.width, c.height);
          if (isBlackFrame(ctx, c.width, c.height)) { fail(); return; }
          c.toBlob((b) => { resolve(b); cleanup(); }, "image/jpeg", 0.8);
        } catch { fail(); }
      };
      v.onerror = fail;
    } catch { resolve(null); }
  });
}


const CATEGORIES = Object.keys(UPLOAD_CATEGORY_KEYS) as Array<keyof typeof UPLOAD_CATEGORY_KEYS>;
const MAX_BYTES = 500 * 1024 * 1024; // 500MB
const isVideoFile = (f: File) => f.type.startsWith("video/") || /\.(mp4|mov|m4v|webm|mkv|avi|3gp)$/i.test(f.name);
const isImageFile = (f: File) => f.type.startsWith("image/") || /\.(jpg|jpeg|png|gif|webp|heic|heif)$/i.test(f.name);

function UploadPage() {
  const { t } = useI18n();
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [mounted, setMounted] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [thumbFile, setThumbFile] = useState<File | null>(null);
  const [thumbPreview, setThumbPreview] = useState<string | null>(null);
  const [thumbTitle, setThumbTitle] = useState("");
  const [caption, setCaption] = useState("");
  const [category, setCategory] = useState("For You");
  const [visibility, setVisibility] = useState<"public" | "private">("public");
  const [visibilityOpen, setVisibilityOpen] = useState(false);
  const isPrivate = visibility === "private";
  const setIsPrivate = (v: boolean) => setVisibility(v ? "private" : "public");
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [showCamera, setShowCamera] = useState(false)
  const [framePickerOpen, setFramePickerOpen] = useState(false);
  const [videoMenuOpen, setVideoMenuOpen] = useState(false);
  const [editorFile, setEditorFile] = useState<File | null>(null);
  const [fullscreenPreviewOpen, setFullscreenPreviewOpen] = useState(false);
  const closeFullscreenPreview = useHistoryBackClose(() => setFullscreenPreviewOpen(false), fullscreenPreviewOpen);
  const [uploadPrivacyOpen, setUploadPrivacyOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const galleryImgRef = useRef<HTMLInputElement>(null);
  const galleryVidRef = useRef<HTMLInputElement>(null);
  const cameraPhotoRef = useRef<HTMLInputElement>(null);
  const cameraVideoRef = useRef<HTMLInputElement>(null);
  const thumbRef = useRef<HTMLInputElement>(null);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (mounted && !loading && !user) navigate({ to: "/auth" });
  }, [mounted, user, loading, navigate]);

  useEffect(() => {
    if (!file) { setPreview(null); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    // Don't auto-open the cover picker; user opens it from the ⋮ menu.
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    if (!thumbFile) { setThumbPreview(null); return; }
    const url = URL.createObjectURL(thumbFile);
    setThumbPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [thumbFile]);

  const onPick = (f: File | null) => {
    if (!f) return;
    if (!isImageFile(f) && !isVideoFile(f)) {
      toast.error(t("upload.allowedTypes"));
      return;
    }
    if (f.size > MAX_BYTES) {
      toast.error(t("upload.fileTooLarge"));
      return;
    }
    setFile(f);
  };

  const onPickThumb = (f: File | null) => {
    if (!f) return;
    if (!f.type.startsWith("image/")) return toast.error(t("upload.thumbnailImage"));
    if (f.size > 10 * 1024 * 1024) return toast.error(t("upload.thumbnailTooLarge"));
    setThumbFile(f);
  };


  const handleUpload = async (privacyOverride?: boolean) => {
    if (!user || !file) return;
    const effectiveIsPrivate = resolveUploadPrivacy(isPrivate, privacyOverride);
    setUploading(true);
    setProgress(0);
    try {
      const mediaType = isVideoFile(file) ? "video" : "image";

      // Upload the main media
      const ext = file.name.split(".").pop() || "bin";
      const mediaPath = `${user.id}/${Date.now()}.${ext}`;
      await uploadToStorage({
        bucket: "media",
        path: mediaPath,
        file,
        onProgress: (pct) => setProgress(pct),
      });

      // Produce a moderation image URL: for images the media itself, for videos a captured frame
      let moderationImageUrl = supabase.storage.from("media").getPublicUrl(mediaPath).data.publicUrl;
      let framePath: string | null = null;
      let thumbnailUrl: string | null = thumbFile ? null : null; // will fill below

      if (mediaType === "video") {
        toast.message(t("upload.checkingVideo"));
        const frame = await captureVideoFrame(file);
        if (frame) {
          framePath = `${user.id}/thumbs/${Date.now()}-frame.jpg`;
          const frameFile = new File([frame], "frame.jpg", { type: "image/jpeg" });
          await uploadToStorage({ bucket: "media", path: framePath, file: frameFile });
          moderationImageUrl = supabase.storage.from("media").getPublicUrl(framePath).data.publicUrl;
          if (!thumbFile) thumbnailUrl = moderationImageUrl;
        }
      }

      if (thumbFile) {
        const text = thumbFile.name.split(".").pop() || "jpg";
        const tpath = `${user.id}/thumbs/${Date.now()}.${text}`;
        await uploadToStorage({ bucket: "media", path: tpath, file: thumbFile });
        thumbnailUrl = supabase.storage.from("media").getPublicUrl(tpath).data.publicUrl;
      }

      const publishData = {
        mediaPath,
        mediaType: mediaType as "image" | "video",
        moderationImageUrl,
        title: title.trim() || null,
        caption: caption.trim() || null,
        category,
        isPrivate: effectiveIsPrivate,
        thumbnailUrl,
        thumbnailTitle: thumbTitle.trim() || null,
      };

      // One moderated path for web and native: the native shell posts to
      // /api/public/moderate, the web app calls the server function.
      const result = await publishModeratedPost(publishData);

      if (!result.published) {
        toast.error(
          t(mediaType === "video" ? "upload.videoBlocked" : "upload.imageBlocked", { reason: result.reason }),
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
          onPickGallery={() => { setShowCamera(false); galleryVidRef.current?.click(); }}
          onCapture={(f) => { setShowCamera(false); onPick(f); }}
        />
      )}
      <div className="min-h-screen bg-white">
      <div className="max-w-xl mx-auto">
        <div className="flex items-start justify-between mb-5">
          <div>
            <h1 className="text-2xl font-extrabold mb-1">{t("common.upload")}</h1>
            <p className="text-sm text-slate-500">{t("upload.help")}</p>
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

        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          {!file ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={() => galleryVidRef.current?.click()}
                  className="border-2 border-dashed border-slate-300 rounded-xl py-8 flex flex-col items-center justify-center text-slate-600 hover:border-indigo-400 hover:bg-indigo-50/30 transition"
                >
                  <FolderOpen className="h-8 w-8 mb-2 text-indigo-500" />
                  <span className="font-semibold text-slate-700 text-sm">{t("upload.gallery")}</span>
                  <span className="text-[11px] mt-0.5 text-slate-500">{t("upload.pickVideo")}</span>
                </button>
                <button
                  onClick={() => setShowCamera(true)}
                  className="border-2 border-dashed border-slate-300 rounded-xl py-8 flex flex-col items-center justify-center text-slate-600 hover:border-rose-400 hover:bg-rose-50/30 transition"
                >
                  <Camera className="h-8 w-8 mb-2 text-rose-500" />
                  <span className="font-semibold text-slate-700 text-sm">{t("upload.record")}</span>
                  <span className="text-[11px] mt-0.5 text-slate-500">{t("upload.openCamera")}</span>
                </button>
              </div>
              <button
                onClick={() => galleryImgRef.current?.click()}
                className="w-full border border-slate-200 rounded-xl py-3 flex items-center justify-center gap-2 text-slate-600 hover:bg-slate-50 transition text-sm font-medium"
              >
                <ImageIcon className="h-4 w-4 text-indigo-500" />
                {t("upload.choosePhoto")}
              </button>
              <p className="text-[11px] text-center text-slate-400">{t("upload.sizeHelp")}</p>
            </div>
          ) : (
            <div className="relative rounded-xl overflow-hidden bg-black min-h-[240px] flex items-center justify-center">
              {isVideoFile(file) ? (
                <video
                  key={preview ?? "v"}
                  src={preview ?? undefined}
                  controls
                  playsInline
                  muted
                  autoPlay
                  loop
                  preload="auto"
                  controlsList="nodownload noplaybackrate noremoteplayback"
                  disablePictureInPicture
                  onContextMenu={(e) => e.preventDefault()}
                  onLoadedData={(e) => { e.currentTarget.play().catch(() => {}); }}
                  className="w-full max-h-80 object-contain bg-black"
                />

              ) : (
                <img src={preview ?? undefined} alt={t("common.preview")} className="w-full max-h-80 object-contain" />
              )}
              <button
                onClick={() => setFile(null)}
                className="absolute top-2 right-2 h-8 w-8 rounded-full bg-black/60 text-white flex items-center justify-center"
                aria-label={t("common.remove")}
              >
                <X className="h-4 w-4" />
              </button>
              {isVideoFile(file) && (
                <button
                  onClick={() => setVideoMenuOpen(true)}
                  className="absolute top-2 right-12 h-8 w-8 rounded-full bg-black/60 text-white flex items-center justify-center active:scale-95"
                  aria-label={t("common.moreOptions")}
                >
                  <MoreVertical className="h-4 w-4" />
                </button>
              )}
              {thumbPreview && isVideoFile(file) && (
                <div className="absolute bottom-2 left-2 flex items-center gap-1.5 bg-black/60 text-white text-xs px-2 py-1 rounded">
                  <img src={thumbPreview} alt={t("media.thumbnail")} className="h-5 w-5 rounded object-cover" />
                  <span>{t("upload.thumbnailSet")}</span>
                </div>
              )}
              {!isVideoFile(file) && (
                <div className="absolute bottom-2 left-2 inline-flex items-center gap-1 bg-black/60 text-white text-xs px-2 py-1 rounded">
                  <ImageIcon className="h-3 w-3" />
                  {(file.size / (1024 * 1024)).toFixed(1)} MB
                </div>
              )}
            </div>
          )}

          <input
            ref={inputRef}
            type="file"
            accept="image/*,video/*"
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
          ref={galleryVidRef}
           type="file"
            accept="image/*,video/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              if (!f) return;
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
          <input
            ref={cameraVideoRef}
            type="file"
            accept="video/*"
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
              placeholder={t("upload.titlePlaceholder")}
              className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:border-indigo-400"
            />
          </div>

          <input
            ref={thumbRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => onPickThumb(e.target.files?.[0] ?? null)}
          />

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


      {file && isVideoFile(file) && preview && (
        <VideoThumbnailPicker
          videoSrc={preview}
          open={framePickerOpen}
          onClose={() => setFramePickerOpen(false)}
          onPick={(f) => setThumbFile(f)}
        />
      )}

      {fullscreenPreviewOpen && file && isVideoFile(file) && preview && (
        <div className="fixed inset-0 z-[250] bg-black flex items-center justify-center">
          <video
            src={preview}
            controls
            playsInline
            controlsList="nodownload noplaybackrate noremoteplayback nofullscreen"
            disablePictureInPicture
            onContextMenu={(e) => e.preventDefault()}
            className="w-full h-full object-contain bg-black"
          />
          <button
            onClick={closeFullscreenPreview}
            className="absolute top-4 left-4 h-10 w-10 rounded-full bg-black/60 text-white flex items-center justify-center active:scale-95"
            aria-label={t("common.close")}
          >
            <X className="h-5 w-5" />
          </button>
          <button
            onClick={() => setVideoMenuOpen(true)}
            className="absolute top-4 right-4 h-10 w-10 rounded-full bg-black/60 text-white flex items-center justify-center active:scale-95"
            aria-label={t("common.moreOptions")}
          >
            <MoreVertical className="h-5 w-5" />
          </button>
          <div className="absolute bottom-6 right-6 inline-flex items-center rounded-full bg-indigo-600 shadow-lg overflow-hidden">
            <button
              type="button"
              onClick={() => { setIsPrivate(false); handleUpload(false); }}
              disabled={!file || uploading}
              className={`inline-flex items-center gap-1 px-3 py-2.5 text-xs font-semibold transition disabled:opacity-50 ${
                !isPrivate ? "bg-white/25 text-white" : "text-indigo-100 hover:bg-white/10"
              }`}
              aria-label={t("upload.asPublic")}
            >
              <Globe2 className="h-3.5 w-3.5" />
              {t("privacy.public")}
            </button>
            <div className="w-px h-4 bg-indigo-400/50" />
            <button
              type="button"
              onClick={() => { setIsPrivate(true); handleUpload(true); }}
              disabled={!file || uploading}
              className={`inline-flex items-center gap-1 px-3 py-2.5 text-xs font-semibold transition disabled:opacity-50 ${
                isPrivate ? "bg-white/25 text-white" : "text-indigo-100 hover:bg-white/10"
              }`}
              aria-label={t("upload.asPrivate")}
            >
              <Lock className="h-3.5 w-3.5" />
              {t("privacy.private")}
            </button>
            <div className="w-px h-4 bg-indigo-400/50" />
            <button
              onClick={() => handleUpload()}
              disabled={!file || uploading}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 transition"
              aria-label={t("common.upload")}
            >
              {uploading ? <><Loader2 className="h-4 w-4 animate-spin" /> {progress}%</> : <><Upload className="h-4 w-4" /> {t("common.upload")}</>}
            </button>
          </div>
        </div>
      )}

      {videoMenuOpen && (
        <div
          className="fixed inset-0 z-[300] bg-black/60 flex items-end sm:items-center justify-center"
          onClick={() => setVideoMenuOpen(false)}
        >
          <div
            className="w-full sm:w-80 bg-white rounded-t-2xl sm:rounded-2xl overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => { setVideoMenuOpen(false); if (file) setEditorFile(file); }}
              className="w-full flex items-center gap-3 px-5 py-4 text-left text-sm font-semibold text-slate-800 border-b border-slate-100 active:bg-slate-100"
            >
              <Film className="h-5 w-5" />
              {t("common.edit")}
            </button>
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
              onClick={() => { setVideoMenuOpen(false); setFramePickerOpen(true); }}
              className="w-full flex items-center gap-3 px-5 py-4 text-left text-sm font-semibold text-slate-800 border-b border-slate-100 active:bg-slate-100"
            >
              <Film className="h-5 w-5" />
              {t("upload.chooseThumbnail")}
            </button>
            <button
              onClick={() => { setVideoMenuOpen(false); thumbRef.current?.click(); }}
              className="w-full flex items-center gap-3 px-5 py-4 text-left text-sm font-semibold text-slate-800 border-b border-slate-100 active:bg-slate-100"
            >
              <Upload className="h-5 w-5" />
              {t("upload.uploadThumbnail")}
            </button>
            <button
              onClick={() => setVideoMenuOpen(false)}
              className="w-full py-3 text-sm font-semibold text-slate-600 active:bg-slate-50"
            >
              {t("common.cancel")}
            </button>
          </div>
        </div>
      )}

      {editorFile && (
        <FullscreenVideoEditor
          file={editorFile}
          onClose={() => setEditorFile(null)}
          onConfirm={(editedFile) => { setEditorFile(null); setFile(editedFile); setFullscreenPreviewOpen(false); toast.success(t("upload.cropped")); }}
        />
      )}
    </Layout>
  );
}
