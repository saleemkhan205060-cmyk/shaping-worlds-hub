import { useEffect, useMemo, useRef, useState, useContext } from "react";
import { useHistoryBackClose } from "@/hooks/use-history-back-close";
import { useProfileDirectory } from "@/hooks/use-profile-directory";
import { Link } from "@tanstack/react-router";
import {
  Send,
  Share2,
  X,
  Search,
  Heart,
  MessageCircle,
  Loader2,
  Play,
  Maximize2,
  MoreVertical,
  Film,
  Upload,
  Plus,
  Check,
  Volume2,
  VolumeX,
  ArrowRight,
} from "lucide-react";
import { SearchContext, FullscreenContext } from "@/components/Layout";
import { VideoThumbnailPicker } from "@/components/VideoThumbnailPicker";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { applyPublicFeedRealtimeInsert, applyPublicFeedRealtimeUpdate } from "@/lib/post-privacy";
import { toast } from "sonner";
import { FullscreenVideoPlayer, type FsItem } from "@/components/FullscreenVideoPlayer";
import { CommentsSheet } from "@/components/CommentsSheet";
import { ShareSheet } from "@/components/ShareSheet";
import { MediaActions } from "@/components/MediaActions";
import { CameraCapture } from "@/components/CameraCapture";
import { AvatarImg } from "@/components/AvatarImg";
import { Button } from "@/components/ui/button";
import { Globe2, Lock } from "lucide-react";
import { TextPostCard } from "@/components/TextPostCard";
import {
  BG_PRESETS,
  FONT_PRESETS,
  COLOR_PRESETS,
  SIZE_PRESETS,
  DEFAULT_TEXT_STYLE,
  type TextStyle,
} from "@/components/TextPostStyles";
import { uploadToStorage } from "@/lib/resumable-upload";
import { discardUnpublishedPostUpload, publishModeratedPost } from "@/lib/moderation-bridge";
import { captureVideoFrame } from "@/lib/video-frame";
import { Progress } from "@/components/ui/progress";
import { FullscreenVideoEditor } from "@/components/FullscreenVideoEditor";
import likeSoundAsset from "@/assets/like.mp3.asset.json";
import { Navigation2 } from "lucide-react";
import { resolveAssetUrl } from "@/lib/asset-url";
import { buildShareUrl, shareWithSystemShare } from "@/lib/native-share";
import { useI18n } from "@/lib/i18n";
import { feedElapsedMessage } from "@/lib/feed-localization";
import { UPLOAD_CATEGORY_KEYS } from "@/lib/upload-localization";

let likeAudio: HTMLAudioElement | null = null;
const playLikeSound = () => {
  if (typeof window === "undefined") return;
  try {
    if (!likeAudio) {
      likeAudio = new Audio(resolveAssetUrl(likeSoundAsset.url));
      likeAudio.preload = "auto";
      likeAudio.volume = 0.9;
    }
    likeAudio.currentTime = 0;
    void likeAudio.play().catch(() => {});
  } catch {
    /* ignore */
  }
};


type Post = {
  id: string;
  user_id: string;
  media_url: string | null;
  media_type: "image" | "video" | "text";
  title: string | null;
  caption: string | null;
  category: string | null;
  created_at: string;
  text_style?: unknown;
  thumbnail_url?: string | null;
  is_private?: boolean | null;
};


type Profile = {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
};

type Comment = {
  id: string;
  post_id: string;
  user_id: string;
  content: string;
  created_at: string;
};

const MAX_BYTES = 500 * 1024 * 1024;
const isVideoFile = (f: File) => f.type.startsWith("video/") || /\.(mp4|mov|m4v|webm|mkv|avi|3gp)$/i.test(f.name);
const isImageFile = (f: File) => f.type.startsWith("image/") || /\.(jpg|jpeg|png|gif|webp|heic|heif)$/i.test(f.name);

type SearchTab = "all" | "videos" | "photos" | "users" | "marriage";
const TABS: { id: SearchTab; label: string }[] = [
  { id: "all", label: "feed.all" },
  { id: "videos", label: "feed.videos" },
  { id: "photos", label: "feed.photos" },
];

type MarriageProfile = {
  id: string;
  user_id: string;
  age: number | null;
  looking_for: string | null;
  country: string | null;
  profession: string | null;
  marital_status: string | null;
  religion: string | null;
  about: string | null;
};

const SUGGESTED_PAGE_SIZE = 6;
const SUGGESTED_ROTATE_INTERVAL_MS = 3_000;

export function HomeFeed() {
  const { t } = useI18n();
  const { user } = useAuth();
  const { query, setQuery } = useContext(SearchContext);
  const { setMediaFullscreen } = useContext(FullscreenContext);
  const [posts, setPosts] = useState<Post[]>([]);
  const [suggestedProfiles, setSuggestedProfiles] = useState<Profile[]>([]);
  const [suggestedFollows, setSuggestedFollows] = useState<{
    userId: string | null;
    ids: Set<string>;
    ready: boolean;
  }>({ userId: null, ids: new Set(), ready: false });
  const [suggestedFollowBusyIds, setSuggestedFollowBusyIds] = useState<Set<string>>(new Set());
  const suggestedFollowRequests = useRef(new Set<string>());
  const suggestedFollowGeneration = useRef(0);
  const suggestedCarouselRef = useRef<HTMLDivElement | null>(null);
  const suggestedRotateTimerRef = useRef<number | null>(null);
  const suggestedInteractingRef = useRef(false);
  const { profiles, ensureProfiles } = useProfileDirectory();
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<SearchTab>("all");
  const [marriage, setMarriage] = useState<MarriageProfile[]>([]);
  const [caption, setCaption] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [isPrivate, setIsPrivate] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [textStyle, setTextStyle] = useState<TextStyle>(DEFAULT_TEXT_STYLE);
  const [captionMenuFor, setCaptionMenuFor] = useState<string | null>(null);
  const [privacyMenuFor, setPrivacyMenuFor] = useState<string | null>(null);
  const [editingCaptionId, setEditingCaptionId] = useState<string | null>(null);
  const [editCaptionValue, setEditCaptionValue] = useState("");

  const fileRef = useRef<HTMLInputElement>(null);
  const thumbRef = useRef<HTMLInputElement>(null);
  const [thumbFile, setThumbFile] = useState<File | null>(null);
  const [thumbPreview, setThumbPreview] = useState<string | null>(null);
  const [videoMenuOpen, setVideoMenuOpen] = useState(false);
  const [videoMenuFor, setVideoMenuFor] = useState<string | null>(null);
  const [framePickerOpen, setFramePickerOpen] = useState(false);
  const [editorFile, setEditorFile] = useState<File | null>(null);
  const [fullscreenPreviewOpen, setFullscreenPreviewOpen] = useState(false);
  const closeFullscreenPreview = useHistoryBackClose(() => setFullscreenPreviewOpen(false), fullscreenPreviewOpen);
  const [uploadPrivacyOpen, setUploadPrivacyOpen] = useState(false);
  const captionPressTimer = useRef<number | null>(null);


  // Likes & comments aggregates
  const [likeCounts, setLikeCounts] = useState<Record<string, number>>({});
  const [likedByMe, setLikedByMe] = useState<Record<string, boolean>>({});
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>({});
  const [shareCounts, setShareCounts] = useState<Record<string, number>>({});
  const [commentsOpenFor, setCommentsOpenFor] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [sharePost, setSharePost] = useState<Post | null>(null);

  // Fullscreen player
  const [fsOpen, setFsOpen] = useState(false);
  const [fsIndex, setFsIndex] = useState(0);
  const [showCamera, setShowCamera] = useState(false);

  // Inline video refs for autopause
  const videoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const videoWrapRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);
  const [videoMuted, setVideoMuted] = useState(false);


  // Load posts (paginated: keep the first render bounded, then append pages
  // so the whole feed is reachable instead of stopping at the first 30 posts)
  const PAGE_SIZE = 30;
  const [hasMore, setHasMore] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  const [, setLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);

  const fetchPage = useRef(async (from: number, timeoutMs = 8_000) => {
    const controller = new AbortController();
    // Hard cap: the Android WebView can leave a fetch pending forever, which
    // used to keep the feed spinning. Abort well before that.
    const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const { data, error } = await supabase
        .from("posts")
        .select("id, user_id, media_url, media_type, caption, category, created_at, updated_at, is_private, text_style, title, thumbnail_url, thumbnail_title, is_hidden, is_pinned")
        .eq("is_private", false)
        .eq("is_hidden", false)
        .order("created_at", { ascending: false })
        .range(from, from + PAGE_SIZE - 1)
        .abortSignal(controller.signal);
      if (error) throw error;
      return (data ?? []) as Post[];
    } catch (error) {
      console.error("Feed load failed:", error);
      return null;
    } finally {
      window.clearTimeout(timeoutId);
    }
  }).current;

  // First page: two bounded attempts (~17s worst case) instead of an
  // open-ended retry loop that blocked the UI for minutes.
  const loadPosts = useRef(() => {
    setLoading(true);
    void (async () => {
      let page: Post[] | null = null;
      for (let attempt = 0; attempt < 2 && !page; attempt++) {
        if (attempt > 0) await new Promise((r) => setTimeout(r, 800));
        page = await fetchPage(0, attempt === 0 ? 8_000 : 12_000);
      }
      if (page) {
        setPosts(page);
        setHasMore(page.length === PAGE_SIZE);
        setLoadFailed(false);
      } else {
        setLoadFailed(true);
      }
      setLoading(false);

    })();
  }).current;



  const postsLenRef = useRef(0);
  const hasMoreRef = useRef(true);

  const loadMore = useRef(() => {
    if (loadingMoreRef.current || !hasMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    void (async () => {
      const page = await fetchPage(postsLenRef.current);
      if (page) {
        setPosts((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...page.filter((p) => !seen.has(p.id))];
        });
        setHasMore(page.length === PAGE_SIZE);
      } else {
        // Timed out / offline: stop the sentinel from retrying in a tight loop.
        setHasMore(false);
      }

      loadingMoreRef.current = false;
      setLoadingMore(false);
    })();
  }).current;

  useEffect(() => {
    postsLenRef.current = posts.length;
  }, [posts]);

  useEffect(() => {
    hasMoreRef.current = hasMore;
  }, [hasMore]);

  // Infinite scroll: auto-load the next page when the sentinel becomes visible
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || loading || !hasMore || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) loadMore();
      },
      { rootMargin: "400px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [loadMore, hasMore, loading, posts.length]);


  useEffect(() => {
    loadPosts();
  }, [loadPosts]);

  // Listen for global "home:refresh" event (e.g. from bottom nav Home button)
  useEffect(() => {
    const handler = () => loadPosts();
    window.addEventListener("home:refresh", handler);
    return () => window.removeEventListener("home:refresh", handler);
  }, [loadPosts]);

    // Load real suggested people from profiles
  useEffect(() => {
    let active = true;

    const loadSuggestedProfiles = async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, username, display_name, avatar_url")
        .order("id", { ascending: true })
        .limit(100);

      if (!active || error || !data) return;

      const seen = new Set<string>();
      const uniqueProfiles = (data as Profile[]).filter((profile) => {
        if (profile.id === user?.id || seen.has(profile.id)) return false;
        seen.add(profile.id);
        return true;
      });
      setSuggestedProfiles(uniqueProfiles);
    };

    void loadSuggestedProfiles();

    return () => {
      active = false;
    };
  }, [user?.id]);

  // Auto-rotate Suggested People by 6 profiles every 15 seconds while keeping manual swipe working
  useEffect(() => {
    const el = suggestedCarouselRef.current;
    if (!el) return;
    el.scrollTo({ left: 0, behavior: "auto" });
    if (suggestedProfiles.length <= SUGGESTED_PAGE_SIZE) return;

    const clearTimer = () => {
      if (suggestedRotateTimerRef.current !== null) {
        window.clearTimeout(suggestedRotateTimerRef.current);
        suggestedRotateTimerRef.current = null;
      }
    };

    const advanceCarousel = () => {
      const container = suggestedCarouselRef.current;
      if (!container || suggestedInteractingRef.current || document.hidden) return;
      const cards = Array.from(container.children) as HTMLElement[];
      const firstCard = cards[0];
      const secondCard = cards[1];
      if (!firstCard || !secondCard || cards.length <= SUGGESTED_PAGE_SIZE) return;

      const maxScroll = Math.max(0, container.scrollWidth - container.clientWidth);
      if (maxScroll <= 1) return;

      const isRtl = window.getComputedStyle(container).direction === "rtl";
      const currentScrolled = Math.abs(container.scrollLeft);
      const firstLeft = firstCard.getBoundingClientRect().left;
      const cardStep = Math.abs(secondCard.getBoundingClientRect().left - firstLeft);
      if (cardStep <= 0) return;

      const behavior: ScrollBehavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth";

        if (currentScrolled >= maxScroll - 4) {
       container.scrollTo({ left: 0, behavior: "auto" });
        return;
        }

      const currentIndex = Math.round(currentScrolled / cardStep);
      const maxStartIndex = cards.length - SUGGESTED_PAGE_SIZE;
      const nextIndex = Math.min(currentIndex + 2, maxStartIndex);
      const targetCard = cards[nextIndex];
      if (!targetCard) return;

      const targetOffset = Math.min(
        Math.abs(targetCard.getBoundingClientRect().left - firstLeft),
        maxScroll
      );
      container.scrollTo({ left: isRtl ? -targetOffset : targetOffset, behavior });
    };

    const scheduleNext = () => {
      clearTimer();
      suggestedRotateTimerRef.current = window.setTimeout(() => {
        advanceCarousel();
        scheduleNext();
      }, SUGGESTED_ROTATE_INTERVAL_MS);
    };

    let releaseListener: (() => void) | null = null;
    const clearReleaseListener = () => {
      if (!releaseListener) return;
      window.removeEventListener("pointerup", releaseListener);
      window.removeEventListener("pointercancel", releaseListener);
      releaseListener = null;
    };

    const onPointerDown = () => {
      suggestedInteractingRef.current = true;
      clearTimer();
      clearReleaseListener();
      releaseListener = () => {
        suggestedInteractingRef.current = false;
        clearReleaseListener();
        scheduleNext();
      };
      window.addEventListener("pointerup", releaseListener, { once: true });
      window.addEventListener("pointercancel", releaseListener, { once: true });
    };

    const onTouchStart = () => {
      suggestedInteractingRef.current = true;
      clearTimer();
    };

    const onTouchEnd = () => {
      suggestedInteractingRef.current = false;
      scheduleNext();
    };

    const onWheel = () => {
      scheduleNext();
    };

    const onVisibilityChange = () => {
      if (!document.hidden) scheduleNext();
    };

    el.addEventListener("pointerdown", onPointerDown, { passive: true });
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchend", onTouchEnd, { passive: true });
    el.addEventListener("touchcancel", onTouchEnd, { passive: true });
    el.addEventListener("wheel", onWheel, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);

    scheduleNext();

    return () => {
      clearTimer();
      clearReleaseListener();
      suggestedInteractingRef.current = false;
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
      el.removeEventListener("wheel", onWheel);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [suggestedProfiles]);

  // Read only the signed-in user's follows for the suggested profiles.
  useEffect(() => {
    const generation = ++suggestedFollowGeneration.current;
    const userId = user?.id ?? null;
    const targetIds = suggestedProfiles.map((profile) => profile.id);
    suggestedFollowRequests.current.clear();
    setSuggestedFollowBusyIds(new Set());
    setSuggestedFollows({ userId, ids: new Set(), ready: false });
    if (!userId || targetIds.length === 0) return;

    const loadSuggestedFollows = async () => {
      try {
        const { data, error } = await supabase
          .from("follows")
          .select("following_id")
          .eq("follower_id", userId)
          .in("following_id", targetIds);
        if (generation !== suggestedFollowGeneration.current) return;
        if (error) throw error;
        setSuggestedFollows({
          userId,
          ids: new Set((data ?? []).map((row) => row.following_id)),
          ready: true,
        });
      } catch {
        if (generation === suggestedFollowGeneration.current) {
          toast.error(t("profile.followFailed"));
        }
      }
    };
    void loadSuggestedFollows();
    return () => {
      suggestedFollowGeneration.current++;
    };
  }, [user?.id, suggestedProfiles, t]);

  const handleToggleSuggestedFollow = async (targetId: string) => {
    if (!user) {
      toast.error(t("player.signInToFollow"));
      return;
    }
    if (
      user.id === targetId ||
      suggestedFollows.userId !== user.id ||
      !suggestedFollows.ready ||
      suggestedFollowRequests.current.has(targetId)
    ) return;

    const generation = suggestedFollowGeneration.current;
    const wasFollowed = suggestedFollows.ids.has(targetId);
    suggestedFollowRequests.current.add(targetId);
    setSuggestedFollowBusyIds(new Set(suggestedFollowRequests.current));
    try {
      const { error } = wasFollowed
        ? await supabase.from("follows").delete()
            .eq("follower_id", user.id).eq("following_id", targetId)
        : await supabase.from("follows").insert({
            follower_id: user.id,
            following_id: targetId,
          });
      if (error && (wasFollowed || error.code !== "23505")) throw error;
      if (generation !== suggestedFollowGeneration.current) return;
      setSuggestedFollows((prev) => {
        const ids = new Set(prev.ids);
        if (wasFollowed) ids.delete(targetId);
        else ids.add(targetId);
        return { ...prev, ids };
      });
    } catch {
      if (generation === suggestedFollowGeneration.current) {
        toast.error(t(wasFollowed ? "profile.unfollowFailed" : "profile.followFailed"));
      }
    } finally {
      if (generation === suggestedFollowGeneration.current) {
        suggestedFollowRequests.current.delete(targetId);
        setSuggestedFollowBusyIds(new Set(suggestedFollowRequests.current));
      }
    }
  };

  // Load profiles used by feed posts
  useEffect(() => {
    ensureProfiles(posts.map((p) => p.user_id));
  }, [posts, ensureProfiles]);

  // Load like/comment counts whenever posts change
  useEffect(() => {
    const ids = posts.map((p) => p.id);
    if (ids.length === 0) return;
    (async () => {
      const [likesRes, { data: comments }, { data: shares }] = await Promise.all([
        user
          ? supabase.from("post_likes").select("post_id,user_id").in("post_id", ids)
          : (supabase.rpc as any)("get_post_like_counts", { post_ids: ids }),
        supabase.from("post_comments").select("post_id").in("post_id", ids),
        supabase.from("post_shares").select("post_id").in("post_id", ids),
      ]);
      const likes = (likesRes as any)?.data;
      const lc: Record<string, number> = {};
      const me: Record<string, boolean> = {};
      (likes ?? []).forEach((l: any) => {
        if (!user) {
          lc[l.post_id] = Number(l.like_count ?? 0);
          return;
        }
        lc[l.post_id] = (lc[l.post_id] ?? 0) + 1;
        if (l.user_id === user.id) me[l.post_id] = true;
      });
      const cc: Record<string, number> = {};
      (comments ?? []).forEach((c: any) => {
        cc[c.post_id] = (cc[c.post_id] ?? 0) + 1;
      });
      const sc: Record<string, number> = {};
      (shares ?? []).forEach((s: any) => {
        sc[s.post_id] = (sc[s.post_id] ?? 0) + 1;
      });
      setLikeCounts(lc);
      setLikedByMe(me);
      setCommentCounts(cc);
      setShareCounts(sc);
    })();
  }, [posts, user?.id]);

  // Realtime posts
  useEffect(() => {
    const ch = supabase
      .channel("posts-feed")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "posts" },
        (payload) => {
          const np = payload.new as Post;
          setPosts((prev) => applyPublicFeedRealtimeInsert(prev, np));
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "posts" },
        (payload) => {
          const updated = payload.new as Post;
          setPosts((prev) => applyPublicFeedRealtimeUpdate(prev, updated));
        }
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "posts" },
        (payload) => {
          const old = payload.old as Post;
          setPosts((prev) => prev.filter((p) => p.id !== old.id));
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, []);

  // File preview
  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);


  useEffect(() => {
    if (!thumbFile) { setThumbPreview(null); return; }
    const url = URL.createObjectURL(thumbFile);
    setThumbPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [thumbFile]);


  // Only ONE inline video element is mounted at a time (the most visible one).
  // Android WebView has a very small pool of media decoders: keeping a <video>
  // per feed item exhausts it and the whole app stops responding to touches.
  useEffect(() => {
    if (typeof window === "undefined" || typeof IntersectionObserver === "undefined") return;
    const ratios = new Map<string, number>();
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          const id = (e.target as HTMLElement).dataset.postid;
          if (id) ratios.set(id, e.isIntersecting ? e.intersectionRatio : 0);
        });
        let bestId: string | null = null;
        let best = 0.5;
        ratios.forEach((r, id) => {
          if (r > best) {
            best = r;
            bestId = id;
          }
        });
        setActiveVideoId((prev) => (prev === bestId ? prev : bestId));
      },
      { threshold: [0, 0.25, 0.5, 0.75, 1] },
    );
    Object.values(videoWrapRefs.current).forEach((el) => {
      if (el) io.observe(el);
    });
    return () => io.disconnect();
  }, [posts]);

  // Keep the single active inline video synced with the user's sound toggle
  useEffect(() => {
    if (!activeVideoId) return;
    const v = videoRefs.current[activeVideoId];
    if (!v) return;
    v.muted = videoMuted;
    v.volume = 1;
    v.play().catch(() => {
      if (!videoMuted) {
        v.muted = true;
        setVideoMuted(true);
        v.play().catch(() => {});
      }
    });
  }, [activeVideoId, videoMuted]);

  const toggleInlineVideoMute = (postId: string, e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    const isTargetActive = activeVideoId === postId;
    const nextMuted = isTargetActive ? !videoMuted : false;
    setVideoMuted(nextMuted);
    if (!isTargetActive) {
      setActiveVideoId(postId);
      return;
    }
    const v = videoRefs.current[postId];
    if (v) {
      v.muted = nextMuted;
      v.volume = 1;
      if (!nextMuted && v.paused) {
        v.play().catch(() => {});
      }
    }
  };


  const pickFile = (f: File | null) => {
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
    setFullscreenPreviewOpen(isVideoFile(f));
  };

  const submit = async (privacyOverride?: boolean) => {
    if (!user) {
      toast.error(t("feed.signInPost"));
      return;
    }
    const shouldBePrivate = privacyOverride ?? isPrivate;
    const text = caption.trim();
    if (!file && !text) {
      toast.error(t("feed.contentRequired"));
      return;
    }
    setPosting(true);
    // Files stored for this upload, removed again if it does not become a post.
    const stored: string[] = [];
    let checkRequested = false;
    try {
      if (!file) {
        const { error: insErr } = await supabase.from("posts").insert({
          user_id: user.id,
          media_url: null,
          media_type: "text",
          caption: text,
          category: "For You",
          is_private: shouldBePrivate,
          text_style: textStyle as unknown as Record<string, unknown>,
        } as never);
        if (insErr) throw insErr;
      } else {

        const ext = file.name.split(".").pop() || "bin";
        const path = `${user.id}/${Date.now()}.${ext}`;
        setUploadPct(0);
        await uploadToStorage({
          bucket: "media",
          path,
          file,
          onProgress: (pct) => setUploadPct(pct),
        });
        stored.push(path);
        const media_type: "image" | "video" = isVideoFile(file) ? "video" : "image";

        // Same safety check as the Upload screen: images are checked directly,
        // videos through a captured frame.
        let moderationImageUrl = supabase.storage.from("media").getPublicUrl(path).data.publicUrl;
        let thumbnail_url: string | null = null;
        if (media_type === "video") {
          const frame = await captureVideoFrame(file);
          if (frame) {
            const framePath = `${user.id}/thumbs/${Date.now()}-frame.jpg`;
            const frameFile = new File([frame], "frame.jpg", { type: "image/jpeg" });
            await uploadToStorage({ bucket: "media", path: framePath, file: frameFile });
            stored.push(framePath);
            moderationImageUrl = supabase.storage.from("media").getPublicUrl(framePath).data.publicUrl;
          }
        }
        if (thumbFile) {
          const text2 = thumbFile.name.split(".").pop() || "jpg";
          const tpath = `${user.id}/thumbs/${Date.now()}.${text2}`;
          await uploadToStorage({ bucket: "media", path: tpath, file: thumbFile });
          stored.push(tpath);
          thumbnail_url = supabase.storage.from("media").getPublicUrl(tpath).data.publicUrl;
        }

        // The post is created only after the file passes the check.
        checkRequested = true;
        const result = await publishModeratedPost({
          mediaPath: path,
          mediaType: media_type,
          moderationImageUrl,
          title: null,
          caption: text || null,
          category: "For You",
          isPrivate: shouldBePrivate,
          thumbnailUrl: thumbnail_url,
          thumbnailTitle: null,
        });
        if (!result.published) {
          toast.error(
            result.rejected === "thumbnail"
              ? t("media.thumbnailRejected", { reason: result.reason })
              : t(media_type === "video" ? "upload.videoBlocked" : "upload.imageBlocked", { reason: result.reason }),
            { duration: 6000 },
          );
          return;
        }
      }
      setCaption("");
      setFile(null);
      closeFullscreenPreview();
      setUploadPrivacyOpen(false);
      setThumbFile(null);
      setIsPrivate(false);
      setTextStyle(DEFAULT_TEXT_STYLE);

      toast.success(t("feed.posted"));
    } catch (e: any) {
      console.error("[HomeFeed.submit] post failed:", e);
      void discardUnpublishedPostUpload(stored, { checkRequested, error: e });
      const msg =
        (e && typeof e === "object" && (e.message || e.error_description || e.hint || e.details)) ||
        (e instanceof Error ? e.message : null) ||
        (typeof e === "string" ? e : JSON.stringify(e));
      toast.error(t("feed.postFailed", { reason: String(msg) }));

    } finally {
      setPosting(false);
      setUploadPct(0);
    }
  };

  // Load marriage profiles when the Marriage tab is selected
  useEffect(() => {
    if (tab !== "marriage" || marriage.length > 0) return;
    supabase
      .from("marriage_profiles")
      .select("*")
      .limit(100)
      .then(({ data }) => setMarriage(((data ?? []) as MarriageProfile[])));
  }, [tab, marriage.length]);

  const q = query.trim().toLowerCase();

  const filtered = useMemo(() => {
    let base = posts;
    if (tab === "photos") base = base.filter((p) => p.media_type === "image");
    else if (tab === "videos") base = base.filter((p) => p.media_type === "video");
    else if (tab === "all") base = base;
    if (!q) return base;
    return base.filter((p) => {
      const prof = profiles[p.user_id];
      const caption = (p.caption ?? "").toLowerCase();
      return (
        caption.includes(q) ||
        (p.category ?? "").toLowerCase().includes(q) ||
        (prof?.username ?? "").toLowerCase().includes(q) ||
        (prof?.display_name ?? "").toLowerCase().includes(q)
      );
    });
  }, [query, posts, profiles, tab, q]);

  const matchedProfiles = useMemo(() => {
    if (!q) return [];
    return Object.values(profiles).filter(
      (p) =>
        (p.username ?? "").toLowerCase().includes(q) ||
        (p.display_name ?? "").toLowerCase().includes(q)
    );
  }, [q, profiles]);

  const matchedMarriage = useMemo(() => {
    if (!q) return marriage;
    return marriage.filter((m) => {
      const prof = profiles[m.user_id];
      return (
        (prof?.display_name ?? "").toLowerCase().includes(q) ||
        (prof?.username ?? "").toLowerCase().includes(q) ||
        (m.country ?? "").toLowerCase().includes(q) ||
        (m.profession ?? "").toLowerCase().includes(q) ||
        (m.religion ?? "").toLowerCase().includes(q) ||
        (m.about ?? "").toLowerCase().includes(q)
      );
    });
  }, [q, marriage, profiles]);


  // Media posts eligible for fullscreen
  const mediaPosts = useMemo(
    () => filtered.filter((p) => (p.media_type === "image" || p.media_type === "video") && p.media_url),
    [filtered]
  );

  const openFullscreen = (postId: string) => {
    const idx = mediaPosts.findIndex((p) => p.id === postId);
    if (idx < 0) return;
    // pause all inline videos
    Object.values(videoRefs.current).forEach((v) => v?.pause());
    setFsIndex(idx);
    setFsOpen(true);
    setMediaFullscreen(true);
  };

  const fsItems: FsItem[] = mediaPosts.map((p) => ({
    id: p.id,
    user_id: p.user_id,
    media_url: p.media_url!,
    media_type: p.media_type as "image" | "video",
    caption: p.caption,
    created_at: p.created_at,
    thumbnail_url: p.thumbnail_url ?? null,
  }));

  const toggleLike = async (postId: string) => {
    if (!user) {
      toast.error(t("feed.signInLike"));
      return;
    }
    const isLiked = !!likedByMe[postId];
    if (!isLiked) playLikeSound();
    // optimistic
    setLikedByMe((m) => ({ ...m, [postId]: !isLiked }));
    setLikeCounts((c) => ({ ...c, [postId]: Math.max(0, (c[postId] ?? 0) + (isLiked ? -1 : 1)) }));
    if (isLiked) {
      const { error } = await supabase
        .from("post_likes")
        .delete()
        .eq("post_id", postId)
        .eq("user_id", user.id);
      if (error) {
        setLikedByMe((m) => ({ ...m, [postId]: true }));
        setLikeCounts((c) => ({ ...c, [postId]: (c[postId] ?? 0) + 1 }));
        toast.error(t("feed.unlikeFailed"));
      }
    } else {
      const { error } = await supabase
        .from("post_likes")
        .insert({ post_id: postId, user_id: user.id });
      if (error) {
        setLikedByMe((m) => ({ ...m, [postId]: false }));
        setLikeCounts((c) => ({ ...c, [postId]: Math.max(0, (c[postId] ?? 1) - 1) }));
        toast.error(t("feed.likeFailed"));
      }
    }
  };

  const cancelCaptionPress = () => {
    if (captionPressTimer.current) {
      window.clearTimeout(captionPressTimer.current);
      captionPressTimer.current = null;
    }
  };

  const timeAgo = (dateStr: string) => {
    const { key, count } = feedElapsedMessage(dateStr, Date.now());
    return t(key, { count });
  };

  const startCaptionPress = (post: Post) => {
    if (!user || user.id !== post.user_id) return;
    cancelCaptionPress();
    captionPressTimer.current = window.setTimeout(() => {
      setCaptionMenuFor(post.id);
      captionPressTimer.current = null;
    }, 550);
  };

  const openCaptionEditor = (post: Post) => {
    setCaptionMenuFor(null);
    setEditCaptionValue(post.caption ?? "");
    setEditingCaptionId(post.id);
  };

  const saveCaptionEdit = async () => {
    if (!editingCaptionId || !user) return;
    const newCaption = editCaptionValue.trim();
    const { error } = await supabase
      .from("posts")
      .update({ caption: newCaption || null })
      .eq("id", editingCaptionId)
      .eq("user_id", user.id);
    if (error) {
      toast.error(t("feed.titleFailed"));
      return;
    }
    setPosts((prev) => prev.map((p) => (p.id === editingCaptionId ? { ...p, caption: newCaption || null } : p)));
    setEditingCaptionId(null);
    setEditCaptionValue("");
    toast.success(t("feed.titleUpdated"));
  };

  return (
    <section className="mt-0 space-y-0">
      <style>{`
        .suggested-follow-badge {
          --suggested-follow-background: #19D66B;
          --suggested-follow-foreground: #003D25;
          --suggested-follow-border: #FFFFFF;
        }
      `}</style>
       {/* Suggested People For You */}
      <div className="bg-[#005A35] rounded-2xl border border-[#19D66B] p-3 mt-2 mx-[-8px] shadow-sm">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-bold text-white">
            Suggested People For You
          </h2>
             <Link
             to="/all-users"
             className="inline-flex items-center gap-1 px-2 py-1 text-white text-sm font-bold hover:text-[#7CFF3B] transition-colors"            >
            ALL
          <ArrowRight className="h-5 w-5 text-white" />
        </Link>
         </div>

        {suggestedProfiles.length > 0 ? (
          <div
            ref={suggestedCarouselRef}
            className="flex gap-2 overflow-x-auto snap-x snap-mandatory scrollbar-hide"
          >
            {suggestedProfiles.map((p) => {
              const name = p.display_name || p.username || "VIP Member";
              const isFollowed = suggestedFollows.userId === user?.id && suggestedFollows.ids.has(p.id);
              const isBusy = suggestedFollowBusyIds.has(p.id);

              return (
                <div
                  key={p.id}
                  className="shrink-0 w-[calc((100%-40px)/6)] min-w-[calc((100%-40px)/6)] snap-start flex flex-col items-center text-center"
                >
                  <div className="relative w-full aspect-square shrink-0">
                    <Link
                      to="/u/$id"
                      params={{ id: p.id }}
                      className="absolute inset-0 block w-full h-full aspect-square rounded-full overflow-hidden border-3 border-white bg-[#004A2D]"
                    >
                      <AvatarImg
                        src={p.avatar_url}
                        alt={name}
                        className="w-full h-full object-cover"
                      />
                    </Link>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      disabled={isBusy || (!!user && (suggestedFollows.userId !== user.id || !suggestedFollows.ready))}
                      onClick={() => void handleToggleSuggestedFollow(p.id)}
                      aria-label={`${t(isFollowed ? "profile.unfollow" : "player.follow")} ${name}`}
                      title={t(isFollowed ? "profile.unfollow" : "player.follow")}
                      className="suggested-follow-badge absolute -right-0.5 -bottom-0.5 z-10 h-4 w-4 rounded-full border border-[var(--suggested-follow-border)] bg-[var(--suggested-follow-background)] text-[var(--suggested-follow-foreground)] hover:bg-[var(--suggested-follow-background)] hover:text-[var(--suggested-follow-foreground)] p-0 shadow-sm [&_svg]:size-2.5"
                    >
                      {isFollowed ? <Check className="h-2.5 w-2.5" strokeWidth={3} /> : <Plus className="h-2.5 w-2.5" strokeWidth={3} />}
                    </Button>
                  </div>

                  <Link
                    to="/u/$id"
                    params={{ id: p.id }}
                    className="text-[10px] text-white font-semibold mt-1.5 truncate w-full"
                  >
                    {name}
                  </Link>

                  <Link
                    to="/u/$id"
                    params={{ id: p.id }}
                    className="mt-1 sm:mt-0.5 inline-block max-w-full truncate text-[clamp(6px,1.75vw,8px)] leading-tight sm:leading-normal font-bold text-white bg-[#19D66B] rounded-full px-0.5 py-0.5 sm:px-1 sm:py-0 whitespace-nowrap"
                  >
                    View Profile
                  </Link>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-white/70 text-center py-4">
            No suggested profiles available.
          </p>
        )}

        {/* Upload Section */}
        {user ? (
          <div className="hidden md:block border-t border-[#19D66B]/40 pt-3 mt-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-white/80">
                Share a photo or video
              </span>

              {file ? (
                <button
                  type="button"
                  onClick={() => submit()}
                  disabled={posting}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#19D66B] text-[#003D25] text-xs font-bold disabled:opacity-50"
                >
                  {posting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  {posting ? t("common.uploading") : t("media.post")}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#19D66B] text-[#003D25] text-xs font-bold"
                >
                  <Upload className="h-4 w-4" />
                  + Upload
                </button>
              )}

              <input
                ref={fileRef}
                type="file"
                accept="image/*,video/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  e.currentTarget.value = "";
                  pickFile(f);
                }}
              />
            </div>

            {preview && file && (
              <div className="relative mt-3 rounded-xl overflow-hidden bg-black">
                {isVideoFile(file) ? (
                  <video
                    src={preview}
                    controls
                    controlsList="nodownload noplaybackrate noremoteplayback nofullscreen"
                    disablePictureInPicture
                    onContextMenu={(e) => e.preventDefault()}
                    className="w-full max-h-72 object-contain"
                  />
                ) : (
                  <img
                    src={preview}
                    alt={t("common.preview")}
                    className="w-full max-h-72 object-contain"
                  />
                )}

                <button
                  type="button"
                  onClick={() => {
                    setFile(null);
                    setFullscreenPreviewOpen(false);
                  }}
                  className="absolute top-2 right-2 h-7 w-7 rounded-full bg-black/60 text-white flex items-center justify-center"
                  aria-label={t("common.remove")}
                >
                  <X className="h-3.5 w-3.5" />
                </button>

                {isVideoFile(file) && (
                  <button
                    type="button"
                    onClick={() => setVideoMenuOpen(true)}
                    className="absolute top-2 right-11 h-7 w-7 rounded-full bg-black/60 text-white flex items-center justify-center"
                    aria-label={t("common.moreOptions")}
                  >
                    <MoreVertical className="h-3.5 w-3.5" />
                  </button>
                )}

                {thumbPreview && isVideoFile(file) && (
                  <div className="absolute bottom-2 left-2 flex items-center gap-1.5 bg-black/60 text-white text-[11px] px-2 py-1 rounded">
                    <img
                      src={thumbPreview}
                      alt={t("media.thumbnail")}
                      className="h-5 w-5 rounded object-cover"
                    />
                    <span>{t("upload.thumbnailSet")}</span>
                  </div>
                )}

                {posting && (
                  <div className="absolute inset-x-0 bottom-0 bg-black/60 p-2 space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-white">
                      <span>{t("common.uploading")}</span>
                      <span className="font-semibold tabular-nums">
                        {uploadPct}%
                      </span>
                    </div>
                    <Progress value={uploadPct} className="h-1.5 bg-white/20" />
                  </div>
                )}
              </div>
            )}

            <input
              ref={thumbRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) setThumbFile(f);
                e.currentTarget.value = "";
              }}
            />
          </div>
        ) : (
          <div className="border-t border-[#19D66B]/40 pt-3 mt-2 text-center text-xs text-white">
            <Link to="/auth" className="font-bold text-[#19D66B]">
              {t("common.signIn")}
            </Link>{" "}
            {t("feed.signInJoin")}
          </div>
        )}
      </div>
      {/* Category tabs */}
        <div className="grid w-full grid-cols-3 items-center gap-3">
        {TABS.map((item) => {
          const active = tab === item.id;
          const color =
               item.id === "videos"
               ? { active: "bg-[#19D66B] text-[#003D25] border-[#19D66B]", inactive: "bg-[#004A2D] text-white border-[#19D66B] hover:bg-[#005A35]" }
               : item.id === "photos"
               ? { active: "bg-[#19D66B] text-[#003D25] border-[#19D66B]", inactive: "bg-[#004A2D] text-white border-[#19D66B] hover:bg-[#005A35]" }
              : item.id === "users"
              ? { active: "bg-sky-500 text-white border-sky-500", inactive: "bg-white text-sky-600 border-sky-200 hover:bg-sky-50" }
              : item.id === "marriage"
              ? { active: "bg-pink-500 text-white border-pink-500", inactive: "bg-white text-pink-600 border-pink-200 hover:bg-pink-50" }
              : { active: "bg-[#19D66B] text-[#003D25] border-[#19D66B]", inactive: "bg-[#004A2D] text-white border-[#19D66B] hover:bg-[#005A35]" };
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
                className={`shrink-0 px-3 py-1 rounded-xl text-xs font-bold border min-w-[68px] transition ${
                active ? color.active + " shadow-sm" : color.inactive
              }`}
            >
              {t(item.label)}
            </button>
          );
        })}
      </div>

      {/* Users tab / People matches */}
      {tab === "users" && matchedProfiles.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-3">
          <p className="text-xs font-semibold text-slate-500 px-2 mb-2">{t("feed.people")}</p>
          <div className="flex gap-3 overflow-x-auto">
            {matchedProfiles.slice(0, 20).map((p) => (
              <Link
                key={p.id}
                to="/u/$id"
                params={{ id: p.id }}
                className="shrink-0 flex flex-col items-center w-16"
              >
                <div className="h-12 w-12 rounded-full bg-gradient-to-br from-indigo-400 to-purple-500 flex items-center justify-center text-white font-bold overflow-hidden">
                  <AvatarImg
                    src={p.avatar_url}
                    alt={p.display_name ?? p.username ?? "?"}
                    className="h-full w-full object-cover"
                  />
                </div>
                <span className="text-[11px] mt-1 truncate w-full text-center">
                  {p.display_name ?? p.username}
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Marriage tab */}
      {tab === "marriage" && (
        <div className="bg-white rounded-2xl border border-slate-200 p-3 space-y-2">
          <p className="text-xs font-semibold text-slate-500 px-2">{t("feed.marriageProfiles")}</p>
          {matchedMarriage.length === 0 ? (
            <p className="text-sm text-slate-500 px-2 py-4 text-center">{t("feed.noMarriageProfiles")}</p>
          ) : (
            matchedMarriage.slice(0, 30).map((m) => {
              const prof = profiles[m.user_id];
              const name = prof?.display_name ?? prof?.username ?? t("feed.member");
              return (
                <Link
                  key={m.id}
                  to="/marriage"
                  className="flex items-center gap-3 p-2 rounded-xl hover:bg-slate-50 transition"
                >
                  <div className="h-10 w-10 rounded-full bg-gradient-to-br from-rose-400 to-pink-500 flex items-center justify-center text-white font-bold overflow-hidden">
                    <AvatarImg src={prof?.avatar_url} alt={name} className="h-full w-full object-cover" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-white truncate">{name}</p>
                    <p className="text-xs text-white truncate">
                    {[m.age && t("feed.age", { age: m.age }), m.country, m.profession].filter(Boolean).join(" · ") || t("feed.tapView")}
                    </p>
                  </div>
                </Link>
              );
            })
          )}
        </div>
      )}

      {/* Feed */}
      {tab !== "users" && tab !== "marriage" && (
      <div className="space-y-1 mx-[-8px]">

        {loading ? (
          <div className="flex items-center justify-center py-10 text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin mr-2" /> {t("common.loading")}
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500 text-sm">
            {query.trim() ? (
              t("feed.noSearchMatches")
            ) : loadFailed ? (
              <>
                <p className="mb-3">{t("feed.loadFailed")}</p>
                <button
                  onClick={() => loadPosts()}
                  className="px-4 py-2 rounded-full bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700"
                >
                  {t("feed.retry")}
                </button>
              </>
            ) : (
              t("feed.noPosts")
            )}
          </div>

        ) : (
          filtered.map((p) => {
            const prof = profiles[p.user_id];
            const name = prof?.display_name ?? prof?.username ?? t("common.user");
            const isLiked = !!likedByMe[p.id];
            const likes = likeCounts[p.id] ?? 0;
            const comments = commentCounts[p.id] ?? 0;
            const hasMedia = (p.media_type === "image" || p.media_type === "video") && p.media_url;
            return (
              <article key={p.id} className="bg-[#005A35] rounded-2xl border border-[#19D66B] overflow-hidden shadow-sm">
                <div className="flex items-center gap-2 px-4 py-1">
                  <Link
                    to="/u/$id"
                    params={{ id: p.user_id }}
                    className="flex items-center gap-3 flex-1 min-w-0 transition rounded-lg -mx-1 px-1 py-0"
                  >
                    <div className="h-9 w-9 rounded-full bg-gradient-to-br from-indigo-400 to-purple-500 flex items-center justify-center text-white text-sm font-bold overflow-hidden">
                      <AvatarImg src={prof?.avatar_url} alt={name} className="h-full w-full object-cover" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="text-sm font-semibold text-white truncate hover:text-[#19D66B]">{name}</p>
                        {(p.media_type === "image" || p.media_type === "video") && (
                          user?.id === p.user_id ? (
                            <div className="relative">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  setPrivacyMenuFor((cur) => cur === p.id ? null : p.id);
                                }}
                                className={`inline-flex items-center gap-0.5 text-[10px] font-medium transition active:scale-95 ${p.is_private ? "text-rose-500" : "text-emerald-500"}`}
                                aria-label={t("feed.changePrivacy")}
                              >
                                {p.is_private ? <><Lock className="h-2.5 w-2.5" /> {t("privacy.private")}</> : <><Globe2 className="h-2.5 w-2.5" /> {t("privacy.public")}</>}
                              </button>
                              {privacyMenuFor === p.id && (
                                <>
                                  <div className="fixed inset-0 z-40" onClick={() => setPrivacyMenuFor(null)} />
                                  <div className="absolute left-0 top-full mt-1 z-50 w-32 rounded-lg border border-slate-200 bg-white shadow-lg overflow-hidden">
                                    {([
                                      { val: false, label: t("privacy.public"), Icon: Globe2, color: "text-emerald-600" },
                                      { val: true, label: t("privacy.private"), Icon: Lock, color: "text-rose-600" },
                                    ] as const).map(({ val, label, Icon, color }) => {
                                      const active = !!p.is_private === val;
                                      return (
                                        <button
                                          key={label}
                                          type="button"
                                          onClick={async (e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            setPrivacyMenuFor(null);
                                            if (active) return;
                                            const prevPosts = posts;
                                            if (val) {
                                              setPosts((arr) => arr.filter((x) => x.id !== p.id));
                                            } else {
                                              setPosts((arr) => arr.map((x) => x.id === p.id ? { ...x, is_private: val } : x));
                                            }
                                            const { error } = await supabase.from("posts").update({ is_private: val } as any).eq("id", p.id);
                                            if (error) {
                                              setPosts(prevPosts);
                                              toast.error(t("feed.privacyFailed"));
                                            } else {
                                              toast.success(val ? t("feed.setPrivate") : t("feed.setPublic"));
                                            }
                                          }}
                                          className={`flex w-full items-center gap-2 px-3 py-2 text-xs font-medium text-left hover:bg-slate-50 ${active ? "bg-slate-50" : ""} ${color}`}
                                        >
                                          <Icon className="h-3.5 w-3.5" /> {label}
                                          {active && <span className="ml-auto text-[10px]">✓</span>}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </>
                              )}
                            </div>
                          ) : (
                            <button

                              type="button"
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                toast.info(p.is_private ? t("feed.isPrivate") : t("feed.isPublic"));
                              }}
                              className={`inline-flex items-center gap-0.5 text-[10px] font-medium transition active:scale-95 ${p.is_private ? "text-rose-500" : "text-emerald-500"}`}
                            >
                              {p.is_private ? <><Lock className="h-2.5 w-2.5" /> {t("privacy.private")}</> : <><Globe2 className="h-2.5 w-2.5" /> {t("privacy.public")}</>}
                            </button>

                          )
                        )}
                        <span className="text-[10px] text-[#19D66B]">{timeAgo(p.created_at)}</span>
                      </div>
                      <p className="text-xs text-white truncate">
                        {p.title || t("feed.noTitle")}
                      </p>
                    </div>
                  </Link>
                </div>
                {p.caption && p.media_type !== "text" && p.media_type !== "video" && (
                  <div className="relative px-4 pb-2">
                    <p
                      className="text-sm whitespace-pre-wrap select-none text-white"
                      onPointerDown={() => startCaptionPress(p)}
                      onPointerUp={cancelCaptionPress}
                      onPointerLeave={cancelCaptionPress}
                      onPointerCancel={cancelCaptionPress}
                      onContextMenu={(e) => {
                        if (user?.id !== p.user_id) return;
                        e.preventDefault();
                        setCaptionMenuFor(p.id);
                      }}
                    >
                      {p.caption}
                    </p>
                    {captionMenuFor === p.id && user?.id === p.user_id && (
                      <button
                        type="button"
                        onClick={() => openCaptionEditor(p)}
                        className="absolute right-4 top-0 rounded-full bg-slate-900 px-3 py-1 text-xs font-semibold text-white shadow-lg"
                      >
                        {t("common.edit")}
                      </button>
                    )}
                  </div>
                )}
                {p.media_type === "text" && p.caption && (
                  <TextPostCard text={p.caption} style={p.text_style} />
                )}
                {p.media_type === "image" && p.media_url && (
                  <MediaActions
                    postId={p.id}
                    ownerId={p.user_id}
                    mediaUrl={p.media_url}
                    caption={p.caption}
                    onDeleted={(id) => setPosts((prev) => prev.filter((x) => x.id !== id))}
                  >
                    <button
                      type="button"
                      onClick={() => openFullscreen(p.id)}
                      className="relative w-full block group"
                      aria-label={t("feed.openImage")}
                    >
                      <img
                        src={p.media_url}
                        alt={p.caption ?? t("media.post")}
                        className="w-full aspect-[4/5] lg:aspect-[9/16] max-w-[420px] mx-auto object-cover bg-slate-100"
                        loading="lazy"
                      />
                      <span className="absolute top-2 right-2 h-8 w-8 rounded-full bg-black/50 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition">
                        <Maximize2 className="h-4 w-4" />
                      </span>
                    </button>
                  </MediaActions>
                )}
                {p.media_type === "video" && p.media_url && (
                  <MediaActions
                    postId={p.id}
                    ownerId={p.user_id}
                    mediaUrl={p.media_url}
                    caption={p.caption}
                    onDeleted={(id) => setPosts((prev) => prev.filter((x) => x.id !== id))}
                  >
                  <div
                    className="relative bg-black aspect-[4/5] lg:aspect-[9/16] max-w-[420px] mx-auto"
                    data-postid={p.id}
                    ref={(el) => {
                      videoWrapRefs.current[p.id] = el;
                    }}
                  >
                    {activeVideoId === p.id ? (
                      <video
                        ref={(el) => {
                          videoRefs.current[p.id] = el;
                        }}
                        src={p.media_url}
                        poster={p.thumbnail_url ?? undefined}
                        playsInline
                        muted={videoMuted}
                        loop
                        autoPlay
                        preload="metadata"
                        className="w-full h-full object-cover cursor-pointer"
                        onClick={() => openFullscreen(p.id)}
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => openFullscreen(p.id)}
                        className="w-full h-full block"
                        aria-label={t("feed.playVideo")}
                      >
                        {p.thumbnail_url ? (
                          <img
                            src={p.thumbnail_url}
                            alt={p.caption ?? t("feed.video")}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="absolute inset-0 flex items-center justify-center text-white/70">
                            <Play className="h-10 w-10" />
                          </span>
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setVideoMenuFor(p.id);
                      }}
                      className="absolute top-2 right-2 h-8 w-8 rounded-full bg-black/50 text-white flex items-center justify-center active:scale-95"
                      aria-label={t("common.moreOptions")}
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => toggleInlineVideoMute(p.id, e)}
                      className="absolute bottom-2 right-2 h-8 w-8 rounded-full bg-black/60 text-white flex items-center justify-center active:scale-95"
                      aria-label={videoMuted ? t("player.unmute") : t("player.mute")}
                      aria-pressed={!videoMuted}
                    >
                      {videoMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                    </button>
                  </div>
                  </MediaActions>
                )}
                <div className="flex items-center gap-5 px-4 py-2 text-sm text-white">
                  <button
                    onClick={() => toggleLike(p.id)}
                    className={`flex flex-col items-center gap-0.5 transition ${isLiked ? "text-rose-500" : "text-white hover:text-[#19D66B]"}`}
                    aria-label={isLiked ? t("feed.unlike") : t("feed.like")}
                  >
                    <Heart className={`h-6 w-6 ${isLiked ? "fill-rose-500" : ""}`} />
                    <span className="text-[11px] font-semibold tabular-nums">{likeCounts[p.id] ?? 0}</span>
                  </button>
                  <button
                    onClick={() => setCommentsOpenFor(p.id)}
                    className="flex flex-col items-center gap-0.5 text-white hover:text-[#19D66B]"
                    aria-label={t("feed.openComments")}
                  >
                    <MessageCircle className="h-6 w-6" />
                    <span className="text-[11px] font-semibold tabular-nums">{commentCounts[p.id] ?? 0}</span>
                  </button>
                  <button
                    onClick={() => {
                      // Always share a VIP Life link. Raw storage/media URLs are
                      // rejected by several mobile share targets and made the
                      // Share button look broken.
                      const shareUrl = buildShareUrl(`/u/${p.user_id}`);
                      const data = {
                        title: p.caption ?? t("feed.shareTitle"),
                        text: p.caption ?? t("feed.shareText"),
                        url: shareUrl,
                        dialogTitle: t("share.post"),
                      };

                      const nativeShare = shareWithSystemShare(data);

                      // Analytics must never delay or block the device share UI.
                      if (user) {
                        void supabase.from("post_shares").insert({ post_id: p.id, user_id: user.id });
                        setShareCounts((c) => ({ ...c, [p.id]: (c[p.id] ?? 0) + 1 }));
                      }

                      if (!nativeShare) {
                        setSharePost(p);
                        setShareOpen(true);
                        return;
                      }
                      void nativeShare.then((result) => {
                        if (result === "failed" || result === "unavailable") {
                          setSharePost(p);
                          setShareOpen(true);
                        }
                      });
                    }}
                    className="flex flex-col items-center gap-0.5 text-white hover:text-[#19D66B]"
                    aria-label={t("common.share")}
                  >
                    <Share2 className="h-6 w-6" />
                    <span className="text-[11px] font-semibold tabular-nums">{shareCounts[p.id] ?? 0}</span>
                  </button>
                  {hasMedia && (
                    <button
                      onClick={() => openFullscreen(p.id)}
                      className="ml-auto flex items-center hover:text-indigo-600 lg:hidden"
                      aria-label={t("feed.openFullscreen")}
                    >
                      <Maximize2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </article>
            );
          })
        )}

        {!loading && !q && filtered.length > 0 && hasMore && (
          <div ref={sentinelRef} className="flex justify-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
          </div>
        )}

      </div>
      )}


      {fsOpen && fsItems.length > 0 && (
        <FullscreenVideoPlayer
          items={fsItems}
          startIndex={fsIndex}
          onClose={() => {
         setFsOpen(false);
        setMediaFullscreen(false);
        }}
        />
      )}

      {commentsOpenFor && (
        <CommentsSheet
          postId={commentsOpenFor}
          onClose={() => setCommentsOpenFor(null)}
          onCountChange={(n) =>
            setCommentCounts((c) => ({ ...c, [commentsOpenFor!]: n }))
          }
        />
      )}

      {editingCaptionId && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 px-4" onClick={() => setEditingCaptionId(null)}>
          <div className="w-full max-w-sm rounded-2xl bg-white p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-3 text-base font-bold">{t("feed.editTitle")}</h3>
            <textarea
              value={editCaptionValue}
              onChange={(e) => setEditCaptionValue(e.target.value)}
              maxLength={500}
              rows={5}
              className="w-full resize-none rounded-xl border border-slate-200 p-3 text-sm outline-none focus:border-indigo-400"
              autoFocus
            />
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingCaptionId(null)}
                className="rounded-full px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100"
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                onClick={saveCaptionEdit}
                className="rounded-full bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                {t("common.save")}
              </button>
            </div>
          </div>
        </div>
      )}

      {showCamera && (
        <CameraCapture
          onClose={() => setShowCamera(false)}
          onPickGallery={() => {
            setShowCamera(false);
            if (fileRef.current) fileRef.current.accept = "video/*";
            fileRef.current?.click();
          }}
          onCapture={(f) => { setShowCamera(false); pickFile(f); }}
        />
      )}

      {editorFile && (
        <FullscreenVideoEditor
          file={editorFile}
          onClose={() => setEditorFile(null)}
          onConfirm={(editedFile) => { setEditorFile(null); pickFile(editedFile); }}
        />
      )}

      {fullscreenPreviewOpen && file && isVideoFile(file) && preview && (
        <div className="fixed inset-0 z-[250] bg-black flex items-center justify-center">
          <style>{`
            .no-fs-video::-webkit-media-controls-fullscreen-button { display: none !important; }
            .no-fs-video::-webkit-media-controls-fullscreen-container { display: none !important; }
          `}</style>
          <video
            src={preview}
            controls
            playsInline
            controlsList="nodownload noplaybackrate noremoteplayback nofullscreen"
            disablePictureInPicture
            onContextMenu={(e) => e.preventDefault()}
            className="w-full h-full object-contain bg-black no-fs-video"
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
            className="absolute top-4 right-4 h-10 w-10 rounded-full text-white flex items-center justify-center active:scale-95 drop-shadow-lg"
            aria-label={t("common.moreOptions")}
          >
            <MoreVertical className="h-5 w-5" />
          </button>
          <div className="absolute top-16 right-4 flex flex-col items-end gap-2">
            <button
              onClick={() => setUploadPrivacyOpen((v) => !v)}
              disabled={posting}
              className="h-10 w-10 rounded-full text-white flex items-center justify-center active:scale-95 disabled:opacity-60 drop-shadow-lg"
              aria-label={t("feed.uploadVideo")}
            >
              {posting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            </button>
            {uploadPrivacyOpen && (
              <div className="w-36 rounded-xl bg-white p-1 shadow-xl">
                <button
                  type="button"
                  onClick={() => { setIsPrivate(false); submit(false); }}
                  disabled={posting}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-slate-800 active:bg-slate-100 disabled:opacity-50"
                >
                  <Globe2 className="h-4 w-4" /> {t("privacy.public")}
                </button>
                <button
                  type="button"
                  onClick={() => { setIsPrivate(true); submit(true); }}
                  disabled={posting}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-slate-800 active:bg-slate-100 disabled:opacity-50"
                >
                  <Lock className="h-4 w-4" /> {t("privacy.private")}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {file && isVideoFile(file) && preview && (
        <VideoThumbnailPicker
          videoSrc={preview}
          open={framePickerOpen}
          onClose={() => setFramePickerOpen(false)}
          onPick={(f) => setThumbFile(f)}
        />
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
            {thumbFile && (
              <button
                onClick={() => { setVideoMenuOpen(false); setThumbFile(null); }}
                className="w-full flex items-center gap-3 px-5 py-4 text-left text-sm font-semibold text-rose-600 border-b border-slate-100 active:bg-slate-100"
              >
                <X className="h-5 w-5" />
                {t("feed.removeThumbnail")}
              </button>
            )}
            <button
              onClick={() => setVideoMenuOpen(false)}
              className="w-full py-3 text-sm font-semibold text-slate-600 active:bg-slate-50"
            >
              {t("common.cancel")}
            </button>
          </div>
        </div>
      )}

      {videoMenuFor && (
        <div
          className="fixed inset-0 z-[300] bg-black/60 flex items-end sm:items-center justify-center"
          onClick={() => setVideoMenuFor(null)}
        >
          <div
            className="w-full sm:w-80 bg-white rounded-t-2xl sm:rounded-2xl overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 pt-5 pb-2">
              <h3 className="text-sm font-bold text-slate-900 mb-3">{t("feed.videoDetails")}</h3>
              <div className="space-y-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">{t("upload.category")}</p>
                  <p className="mt-1 text-sm font-semibold text-slate-800">
                    {(() => {
                      const category = posts.find((p) => p.id === videoMenuFor)?.category || "For You";
                      const key = Object.prototype.hasOwnProperty.call(UPLOAD_CATEGORY_KEYS, category)
                        ? UPLOAD_CATEGORY_KEYS[category as keyof typeof UPLOAD_CATEGORY_KEYS] : undefined;
                      return key ? t(key) : category;
                    })()}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">{t("media.caption")}</p>
                  <p className="mt-1 text-sm text-slate-700 whitespace-pre-wrap">
                    {posts.find((p) => p.id === videoMenuFor)?.caption || t("feed.noCaption")}
                  </p>
                </div>
              </div>
            </div>
            <button
              onClick={() => {
                const postId = videoMenuFor;
                setVideoMenuFor(null);
                openFullscreen(postId);
              }}
              className="w-full flex items-center gap-3 px-5 py-4 text-left text-sm font-semibold text-slate-800 border-t border-slate-100 active:bg-slate-100"
            >
              <Maximize2 className="h-5 w-5" />
              {t("feed.openFullscreen")}
            </button>
            <button
              onClick={() => setVideoMenuFor(null)}
              className="w-full py-3 text-sm font-semibold text-slate-600 active:bg-slate-50 border-t border-slate-100"
            >
              {t("common.close")}
            </button>
          </div>
        </div>
      )}

      {shareOpen && sharePost && (
        <ShareSheet
          open={shareOpen}
          onClose={() => { setShareOpen(false); setSharePost(null); }}
          title={sharePost.caption ?? t("media.post")}
          text={sharePost.caption ?? t("media.checkThisOut")}
          url={buildShareUrl(`/u/${sharePost.user_id}`)}
        />
      )}

    </section>
  );
}

