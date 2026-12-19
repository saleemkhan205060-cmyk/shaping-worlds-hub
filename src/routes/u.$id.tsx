import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Layout } from "../components/Layout";
import { Calendar, CheckCircle2, Play, Heart, UsersRound, Loader2, ArrowLeft, UserPlus, UserCheck, MessageCircle, Pencil, Lock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { FullscreenVideoPlayer, type FsItem } from "@/components/FullscreenVideoPlayer";
import { MediaActions } from "@/components/MediaActions";
import { useAuth } from "@/hooks/use-auth";
import { toast } from "sonner";
import { uploadToStorage } from "@/lib/resumable-upload";
import { moderateMedia } from "@/lib/moderation-bridge";
import { useI18n } from "@/lib/i18n";
import { isAndroidNativeShell } from "@/lib/native-plugins";
import { getOptimizedImageUrl } from "@/lib/image-url";
export const Route = createFileRoute("/u/$id")({
  head: ({ params }) => ({
    links: [
      {
        rel: "canonical",
        href: `https://viplifes.com/u/${params.id}`,
      },
    ],
  }),

  component: UserProfile,
});

type Post = {
  id: string;
  user_id: string;
  media_url: string;
  media_type: "image" | "video" | "text";
  caption: string | null;
  created_at: string;
  thumbnail_url: string | null;
};

type ProfileRow = {
  id: string;
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
  bio: string | null;
  created_at: string;
  cover_url: string | null;
  hide_following?: boolean | null;
  website?: string | null;
  country?: string | null;
  city?: string | null;
  dob?: string | null;
  email?: string | null;
  email_private?: boolean | null;
  gender?: string | null;
  languages?: string | null;
  marital_status?: string | null;
  education?: string | null;
  profession?: string | null;
  age?: number | null;
  living_in?: string | null;
  religion?: string | null;
};

const TABS = ["Posts", "Videos", "Photos"] as const;
type Tab = (typeof TABS)[number];

function UserProfile() {
  const { t } = useI18n();
  const [aboutOpen, setAboutOpen] = useState(false);
  const { id } = Route.useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>("Posts");
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [nameEditorOpen, setNameEditorOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [fsOpen, setFsOpen] = useState(false);
  const [fsIndex, setFsIndex] = useState(0);
  const [followersCount, setFollowersCount] = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [likesCount, setLikesCount] = useState(0);
  const [followersOpen, setFollowersOpen] = useState(false);
  const [followers, setFollowers] = useState<ProfileRow[]>([]);
  const [followersLoading, setFollowersLoading] = useState(false);
  const [followingOpen, setFollowingOpen] = useState(false);
  const [hideFollowing, setHideFollowing] = useState(false);
  const [following, setFollowing] = useState<ProfileRow[]>([]);
  const [followingLoading, setFollowingLoading] = useState(false);
  const [followingUsers, setFollowingUsers] = useState<Set<string>>(new Set());
  const [followBackBusy, setFollowBackBusy] = useState<string | null>(null);
  const [followingActionBusy, setFollowingActionBusy] = useState<string | null>(null);
  const [followingStatus, setFollowingStatus] = useState<Set<string>>(new Set());
  const [isFollowing, setIsFollowing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);

  const isSelf = !!user && user.id === id;
  const coverInputRef = useRef<HTMLInputElement>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const handleCoverChange = async (file: File | null) => {
    if (!file || !user || !isSelf) return;

    if (!file.type.startsWith("image/")) {
      toast.error(t("profile.selectImage"));
      return;
    }

    const ext = file.name.split(".").pop() || "jpg";
    const path = `${user.id}/cover-${Date.now()}.${ext}`;

    try {
      await uploadToStorage({ bucket: "media", path, file });

      // Safety scan BEFORE the photo is linked to the profile. Rejected files
      // are deleted server-side, so other users never see them.
      toast.message(t("profile.checkingPhoto"));
      const verdict = await moderateMedia({ bucket: "media", path, mediaType: "image", surface: "cover" });
      if (!verdict.safe) {
        toast.error(
          t("profile.coverRejected", { reason: verdict.reason ?? t("media.inappropriate") }),
          { duration: 6000 },
        );
        return;
      }

      const { data } = supabase.storage.from("media").getPublicUrl(path);
      const coverUrl = data.publicUrl;

      const { error } = await supabase
        .from("profiles")
        .update({ cover_url: coverUrl })
        .eq("id", user.id);

      if (error) throw error;

      setProfile((prev) => (prev ? { ...prev, cover_url: coverUrl } : prev));

      toast.success(t("profile.coverUpdated"));
    } catch (error) {
      console.error("Cover upload error:", error);
      toast.error(t("profile.coverFailed"));
    }
  };

  const handleAvatarChange = async (file: File | null) => {
    if (!file || !user || !isSelf) return;

    if (!file.type.startsWith("image/")) {
      toast.error(t("profile.selectImage"));
      return;
    }

    const ext = file.name.split(".").pop() || "jpg";
    const path = `${user.id}/avatar-${Date.now()}.${ext}`;

    try {
      await uploadToStorage({ bucket: "media", path, file });

      toast.message(t("profile.checkingPhoto"));
      const verdict = await moderateMedia({ bucket: "media", path, mediaType: "image", surface: "avatar" });
      if (!verdict.safe) {
        toast.error(
          t("profile.avatarRejected", { reason: verdict.reason ?? t("media.inappropriate") }),
          { duration: 6000 },
        );
        return;
      }

      const { data } = supabase.storage.from("media").getPublicUrl(path);
      const avatarUrl = data.publicUrl;

      const { error } = await supabase
        .from("profiles")
        .update({ avatar_url: avatarUrl })
        .eq("id", user.id);

      if (error) throw error;

      setProfile((prev) => (prev ? { ...prev, avatar_url: avatarUrl } : prev));

      toast.success(t("profile.avatarUpdated"));
    } catch (error) {
      console.error("Avatar upload error:", error);
      toast.error(t("profile.avatarFailed"));
    }
  };

  const refreshFollows = () => {
    supabase.from("follows").select("id", { count: "exact", head: true }).eq("following_id", id)
      .then(({ count }) => setFollowersCount(count ?? 0));
    supabase.from("follows").select("id", { count: "exact", head: true }).eq("follower_id", id)
      .then(({ count }) => setFollowingCount(count ?? 0));
    if (user && !isSelf) {
      supabase.from("follows").select("id").eq("follower_id", user.id).eq("following_id", id).maybeSingle()
        .then(({ data }) => setIsFollowing(!!data));
    } else {
      setIsFollowing(false);
    }
    };
  const refreshLikes = async () => {
  let postsQuery = supabase
    .from("posts")
    .select("id")
    .eq("user_id", id);
  if (!isSelf) {
    postsQuery = postsQuery.eq("is_private", false).eq("is_hidden", false);
  }
  const { data: userPosts, error: postsError } = await postsQuery;

  if (postsError) {
    console.error("Likes posts load error:", postsError);
    setLikesCount(0);
    return;
  }

  const postIds = (userPosts ?? []).map((p) => p.id);

  if (postIds.length === 0) {
    setLikesCount(0);
    return;
  }

  const { count, error: likesError } = await supabase
    .from("post_likes")
    .select("id", { count: "exact", head: true })
    .in("post_id", postIds);

  if (likesError) {
    console.error("Likes count load error:", likesError);
    setLikesCount(0);
    return;
  }

  setLikesCount(count ?? 0);
};
  const openFollowers = async () => {
  setFollowersOpen(true);
  setFollowersLoading(true);

  try {
    const { data: followRows, error } = await supabase
      .from("follows")
      .select("follower_id")
      .eq("following_id", id);

    if (error) throw error;

    const followerIds = (followRows ?? []).map((row) => row.follower_id);
    if (user) {
  const { data: myFollowRows, error: myFollowError } = await supabase
    .from("follows")
    .select("following_id")
    .eq("follower_id", user.id)
    .in("following_id", followerIds);

  if (myFollowError) {
    console.error("My following load error:", myFollowError);
  } else {
    setFollowingUsers(
      new Set((myFollowRows ?? []).map((row) => row.following_id))
    );
  }
}

    if (followerIds.length === 0) {
      setFollowers([]);
      return;
    }

    const { data: profilesData, error: profilesError } = await supabase
      .from("profiles")
      .select("id, display_name, username, avatar_url, created_at, cover_url")
      .in("id", followerIds);

    if (profilesError) throw profilesError;

    setFollowers((profilesData ?? []) as ProfileRow[]);
  } catch (error) {
    console.error("Followers load error:", error);
    toast.error(t("profile.loadFollowersFailed"));
  } finally {
    setFollowersLoading(false);
  }
};
        const openFollowing = async () => {
        setFollowingOpen(true);
       setFollowingLoading(true);
          
    try {
      const { data: followRows, error: followsError } = await supabase
        .from("follows")
        .select("following_id")
        .eq("follower_id", id);

      if (followsError) throw followsError;

      const followingIds = (followRows ?? []).map((row) => row.following_id);

      if (followingIds.length === 0) {
        setFollowing([]);
        return;
      }

      const { data: profilesData, error: profilesError } = await supabase
        .from("profiles")
        .select("id, display_name, username, avatar_url, created_at, cover_url")
        .in("id", followingIds);

      if (profilesError) throw profilesError;
      setFollowingStatus(new Set(followingIds));
      setFollowing((profilesData ?? []) as ProfileRow[]);
    } catch (error) {
      console.error("Following load error:", error);
      toast.error(t("profile.loadFollowingFailed"));
      } finally {
     setFollowingLoading(false);
  }
   };

    useEffect(() => {
    setLoading(true);
  const viewingSelf = !!user && user.id === id;
  let profilePostsQuery = supabase
    .from("posts")
    .select("id, user_id, media_url, media_type, caption, created_at, thumbnail_url")
    .eq("user_id", id);
  if (!viewingSelf) {
    profilePostsQuery = profilePostsQuery.eq("is_private", false).eq("is_hidden", false);
  }
   Promise.all([
  supabase
    .from("profiles")
    .select("id, username, display_name, avatar_url, created_at, cover_url, bio, website, hide_following")
    .eq("id", id)
    .maybeSingle(),

  supabase
    .from("profile_about_public")
    .select("dob, email, email_private, gender, languages, marital_status, education, profession, country")
    .eq("user_id", id)
    .maybeSingle(),

  supabase
    .from("marriage_profiles")
    .select("age, city, living_in, religion")
    .eq("user_id", id)
    .maybeSingle(),

  profilePostsQuery.order("created_at", { ascending: false }),
]).then(([{ data: prof }, { data: about }, { data: marriage }, { data: pp }]) => {
  const profRow = prof
    ? ({
        ...prof,
        country: about?.country ?? null,
        dob: about?.dob ?? null,
        email: about?.email ?? null,
        email_private: about?.email_private ?? true,
        gender: about?.gender ?? null,
        languages: about?.languages ?? null,
        marital_status: about?.marital_status ?? null,
        education: about?.education ?? null,
        profession: about?.profession ?? null,
        age: marriage?.age ?? null,
        city: marriage?.city ?? null,
        living_in: marriage?.living_in ?? null,
        religion: marriage?.religion ?? null,
      } as ProfileRow)
    : null;

  setProfile(profRow);
      setHideFollowing(!!profRow?.hide_following);
      setPosts(((pp ?? []) as Post[]).filter((p) => !!p.media_url));
      setLoading(false);
    });
    refreshFollows();
    refreshLikes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, user?.id]);

  const toggleFollow = async () => {
    if (!user) {
      navigate({ to: "/auth" });
      return;
    }
    if (isSelf || followBusy) return;
    setFollowBusy(true);
    if (isFollowing) {
      const { error } = await supabase.from("follows").delete().eq("follower_id", user.id).eq("following_id", id);
      if (error) {
        console.error("Unfollow error:", error);
        toast.error(t("profile.unfollowFailed"));
      } else {
        setIsFollowing(false);
        setFollowersCount((c) => Math.max(0, c - 1));
      }
    } else {
      const { error } = await supabase.from("follows").insert({ follower_id: user.id, following_id: id });
      if (error) {
        console.error("Follow error:", error);
        toast.error(t("profile.followFailed"));
      }
      else {
        setIsFollowing(true);
        setFollowersCount((c) => c + 1);
      }
    }
    setFollowBusy(false);
  };

  if (loading) {
    return (
      <Layout>
        <div className="flex items-center justify-center py-20 text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin mr-2" /> {t("common.loading")}
        </div>
      </Layout>
    );
  }

  if (!profile) {
    return (
      <Layout>
        <div className="text-center py-20 text-slate-500">
          <p>{t("profile.notFound")}</p>
          <Link to="/" className="text-indigo-600 font-semibold mt-3 inline-block">{t("profile.backHome")}</Link>
        </div>
      </Layout>
    );
  }

  const displayName = profile.display_name ?? profile.username ?? t("profile.userFallback");
  const handle = profile.username ?? displayName;
  const coverUrl = profile.cover_url;
  const avatarUrl = profile.avatar_url;
  const optimizedCoverUrl = coverUrl ? getOptimizedImageUrl(coverUrl, 1200) : null;
  const optimizedAvatarUrl = avatarUrl ? getOptimizedImageUrl(avatarUrl, 320, 320) : null;
  const joined = profile.created_at
    ? new Date(profile.created_at).toLocaleDateString(undefined, { month: "long", year: "numeric" })
    : t("profile.joinedRecently");
  const tabKey = (tabName: Tab) =>
    tabName === "Posts" ? "profile.tab.posts" : tabName === "Videos" ? "profile.tab.videos" : "profile.tab.photos";

  const videos = posts.filter((p) => p.media_type === "video");
  const photos = posts.filter((p) => p.media_type === "image");
  const tabCounts: Record<Tab, number> = {
  Posts: posts.length,
  Videos: videos.length,
  Photos: photos.length,
};

  const items: Post[] =
    tab === "Videos" ? videos : tab === "Photos" ? photos : posts;

  const fsItems: FsItem[] = items
    .filter((p) => p.media_type === "image" || p.media_type === "video")
    .map((p) => ({
      id: p.id,
      user_id: p.user_id,
      media_url: p.media_url,
      media_type: p.media_type as "image" | "video",
      caption: p.caption,
      created_at: p.created_at,
      thumbnail_url: p.thumbnail_url,
    }));

  const openAt = (postId: string) => {
    const idx = fsItems.findIndex((f) => f.id === postId);
    if (idx < 0) return;
    setFsIndex(idx);
    setFsOpen(true);
  };

  // Android-only: the WebView scales text with the phone's font size, so the
  // three action buttons get a tighter row that is bounded by the card width
  // and can never push the Message button past its right edge. The browser
  // keeps the original classes, and no system font scaling is touched.
  const androidLayout = isAndroidNativeShell();
  const actionRowCls = androidLayout ? "w-full min-w-0 gap-1" : "gap-1.5";
  const actionBtnCls = androidLayout ? "min-w-0 gap-1 px-2" : "w-fit gap-1.5 px-3";
  const actionIconCls = androidLayout ? "h-4 w-4 shrink-0" : "h-4 w-4";
  const actionLabel = (text: string) =>
    androidLayout ? <span className="min-w-0 truncate">{text}</span> : text;

  return (
    <Layout>
      { nameEditorOpen && (
  <div className="fixed inset-0 z-[600] bg-black/50 flex items-center justify-center p-4">
    <div className="w-full max-w-sm bg-white rounded-2xl p-5">
      <h2 className="text-lg font-bold mb-4">{t("profile.changeName")}</h2>

      <input
        value={newName}
        onChange={(e) => setNewName(e.target.value)}
        className="w-full border rounded-xl px-3 py-2"
        placeholder={t("profile.enterName")}
      />

      <div className="flex justify-end gap-2 mt-4">
        <button
          type="button"
          onClick={() => setNameEditorOpen(false)}
          className="px-4 py-2 rounded-xl bg-slate-100"
        >
          {t("common.cancel")}
        </button>

        <button
          type="button"
          className="px-4 py-2 rounded-xl bg-[#057643] text-white"
          onClick={async () => {
  const trimmedName = newName.trim();
  if (!trimmedName || !user) return;

  const { error } = await supabase
    .from("profiles")
    .update({ display_name: trimmedName })
    .eq("id", user.id);

  if (error) return;

  setProfile((prev) =>
    prev ? { ...prev, display_name: trimmedName } : prev
  );

  setNameEditorOpen(false);
}}
        >
          {t("common.save")}
        </button>
      </div>
    </div>
  </div>
)}
      <div className="mb-3">
        <Link to="/" className="inline-flex items-center gap-1 text-sm text-white hover:text-white">
         <ArrowLeft className="h-4 w-4 text-white" /> {t("profile.back")}
         </Link>>
      </div>

      <div className="rounded-2xl overflow-hidden bg-white border border-slate-200">
        <div className="relative h-40 sm:h-56 bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500">
  {optimizedCoverUrl && (
    <img
      src={optimizedCoverUrl}
      alt="Cover"
      className="absolute inset-0 w-full h-full object-cover"
      referrerPolicy="no-referrer"
      onError={(e) => {
        const image = e.currentTarget;
        if (coverUrl && image.src !== coverUrl) image.src = coverUrl;
      }}
    />
  )}

  {isSelf && (
  <button
    type="button"
    onClick={() => coverInputRef.current?.click()}
      className="absolute bottom-3 right-3 h-9 w-9 rounded-full bg-white/90 shadow-md flex items-center justify-center hover:bg-white transition"
      aria-label={t("profile.editCover")}
    >
      <Pencil className="h-4 w-4 text-slate-700" />
    </button>
  )}

  <input
    ref={coverInputRef}
    type="file"
    accept="image/*"
    className="hidden"
    onChange={(e) => handleCoverChange(e.target.files?.[0] ?? null)}
  />
</div>
        <div className="px-5 sm:px-8 pb-6 -mt-12">
          <div className="flex flex-col sm:flex-row sm:items-end gap-4">
            <div className="relative z-20 w-fit">
             {optimizedAvatarUrl ? (
              <img
                src={optimizedAvatarUrl}
                alt={displayName}
                className="relative z-20 h-24 w-24 sm:h-28 sm:w-28 rounded-full ring-4 ring-white object-cover"
                referrerPolicy="no-referrer"
                onError={(e) => {
                  const image = e.currentTarget;
                  if (avatarUrl && image.src !== avatarUrl) {
                    image.src = avatarUrl;
                    return;
                  }
                  image.style.display = "none";
                }}
              />
            ) : (
              <div className="h-24 w-24 sm:h-28 sm:w-28 rounded-full bg-gradient-to-br from-amber-300 to-pink-500 ring-4 ring-white flex items-center justify-center text-white text-3xl font-bold">
                {displayName[0]?.toUpperCase()}
              </div>
            )}
         {isSelf && (
    <button
    type="button"
    onClick={() => avatarInputRef.current?.click()}
    className="absolute bottom-1 right-1 z-30 h-7 w-7 rounded-full bg-[#057640] shadow-md flex items-center justify-center"
    aria-label={t("profile.changeAvatar")}
  >
    <span className="text-lg font-bold text-white">+</span>
  </button>
)}
              <input
  ref={avatarInputRef}
  type="file"
  accept="image/*"
  className="hidden"
  onChange={(e) => handleAvatarChange(e.target.files?.[0] ?? null)}
/>
            </div>
            <div className="flex-1">
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1">
                <h1 className="text-xl sm:text-2xl font-extrabold">{displayName}</h1>

              </div>
              </div>
              <p className="text-sm text-slate-500">@{handle}</p>
            </div>
          
          </div>
          <div className="mt-3 flex flex-wrap gap-4 text-sm text-slate-500">
            <span className="flex items-center gap-1">
              <Calendar className="h-4 w-4" /> {t("profile.joined", { date: joined })}
            </span>
          </div>
          {profile && (
      <div className={`mt-4 flex items-center ${actionRowCls}`}>
    <button
      type="button"
      onClick={() => setAboutOpen(true)}
      className={`inline-flex items-center rounded-full border border-[#19D66B] bg-[#005A35] py-2 text-sm font-semibold text-white transition hover:bg-[#003D25] ${actionBtnCls}`}
    >
      {actionLabel(t("profile.about"))}
    </button>

    {!isSelf && (
      <>
        <button
          onClick={toggleFollow}
          disabled={followBusy}
          className={`inline-flex items-center rounded-full py-2 text-sm font-semibold transition disabled:opacity-60 ${
            isFollowing
              ? "bg-[#003D25] text-white hover:bg-[#005A35]"
              : "bg-[#057643] text-white hover:bg-[#005A35]"
          } ${actionBtnCls}`}
        >
          {followBusy ? (
            <Loader2 className={`${actionIconCls} animate-spin`} />
          ) : isFollowing ? (
            <UserCheck className={actionIconCls} />
          ) : (
            <UserPlus className={actionIconCls} />
          )}
          {actionLabel(isFollowing ? t("profile.following") : t("profile.follow"))}
        </button>

        <button
          onClick={() => navigate({ to: "/messages", search: { to: id } })}
          className={`inline-flex items-center rounded-full border border-[#19D66B]/50 bg-[#003D25] py-1.5 text-sm font-semibold text-white transition hover:bg-[#005A35] ${actionBtnCls}`}
          aria-label={t("profile.sendMessage")}
        >
          <MessageCircle className={actionIconCls} />
          {actionLabel(t("profile.message"))}
        </button>
      </>
    )}
  </div>
)}
  <div className="mt-5 grid grid-cols-3 gap-3 max-w-md">
     <button
       type="button"
            onClick={openFollowers}
            className="text-left"
            >
           <Stat label={t("profile.followers")} value={String(followersCount)} community />
            </button>
            <button
            type="button"
           onClick={openFollowing}
          className="text-left"
         >
          <Stat
  label={t("profile.followingTitle")}
  value={String(followingCount)}
  community
  locked={hideFollowing}
/>
        </button>
            <Stat label={t("profile.likes")} value={String(likesCount)} likes />
          </div>
        </div>
      </div>
             {followersOpen && (
        <div
          className="fixed inset-0 z-[500] bg-black/50 flex items-center justify-center p-4"
          onClick={() => setFollowersOpen(false)}
        >
          <div
            className="w-full max-w-md max-h-[80vh] bg-white rounded-2xl shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
              <h2 className="font-bold text-lg">{t("profile.followers")}</h2>

              <button
                type="button"
                onClick={() => setFollowersOpen(false)}
                className="h-9 w-9 rounded-full hover:bg-slate-100 flex items-center justify-center text-xl"
                aria-label={t("capture.close")}
              >
                ×
              </button>
            </div>

            <div className="max-h-[65vh] overflow-y-auto">
              {followersLoading ? (
                <div className="py-10 flex justify-center">
                  <Loader2 className="h-6 w-6 animate-spin text-slate-500" />
                </div>
              ) : followers.length === 0 ? (
                <div className="py-10 text-center text-slate-500">
                  {t("profile.noFollowers")}
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {followers.map((follower) => {
                    const name =
                      follower.display_name ?? follower.username ?? t("profile.userFallback");

                    return (
                  <div
                   key={follower.id}
                    onClick={() => {
                      setFollowersOpen(false);
                         navigate({
                            to: "/u/$id",
                            params: { id: follower.id },
                          });
                        }}
                        className="w-full flex items-center gap-3 px-4 py-3 hover:bg-slate-50 text-left"
                      >
                        {follower.avatar_url ? (
                          <img
                            src={follower.avatar_url}
                            alt={name}
                            className="h-11 w-11 rounded-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <div className="h-11 w-11 rounded-full bg-indigo-500 text-white flex items-center justify-center font-bold">
                            {name[0]?.toUpperCase()}
                          </div>
                        )}

                        <div className="min-w-0 flex-1">
                          <p className="font-semibold truncate">{name}</p>

                         {follower.username && (
  <p className="text-sm text-slate-500 truncate">
    @{follower.username}
  </p>
)}
</div>

<button
  type="button"
  disabled={
    followingUsers.has(follower.id) ||
    followBackBusy === follower.id
  }
  onClick={async (e) => {
    e.stopPropagation();

    if (!user || followingUsers.has(follower.id)) return;

    setFollowBackBusy(follower.id);

    const { error } = await supabase
      .from("follows")
      .insert({
        follower_id: user.id,
        following_id: follower.id,
      });

    if (error) {
      toast.error(t("profile.followBackFailed"));
    } else {
      setFollowingUsers((prev) => {
        const next = new Set(prev);
        next.add(follower.id);
        return next;
      });
     setFollowingCount((c) => c + 1);
    }

    setFollowBackBusy(null);
  }}
  className={`mt-1 px-3 py-1 rounded-full text-xs font-semibold ${
    followingUsers.has(follower.id)
      ? "bg-slate-100 text-slate-600"
      : "bg-indigo-600 text-white"
  }`}
>
   {followingUsers.has(follower.id) ? t("profile.following") : t("profile.followBack")}
</button>
                    </div>
                  );
                })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {followingOpen && (
  <div
    className="fixed inset-0 z-[500] bg-black/50 flex items-center justify-center p-4"
    onClick={() => setFollowingOpen(false)}
  >
    <div
      className="w-full max-w-md max-h-[80vh] bg-white rounded-2xl shadow-xl overflow-hidden"
      onClick={(e) => e.stopPropagation()}
    >
  <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
    <div className="flex items-center gap-3">
      <div className="flex items-center gap-1">
  <h2 className="font-bold text-lg">{t("profile.followingTitle")}</h2>
  {hideFollowing && <Lock className="h-4 w-4 text-slate-500" />}
</div>

      {isSelf && (
  <button
    type="button"
    onClick={async () => {
      const next = !hideFollowing;
      setHideFollowing(next);
      const { error } = await supabase
        .from("profiles")
        .update({ hide_following: next })
        .eq("id", id);
      if (error) {
        setHideFollowing(!next);
        toast.error(t("profile.hideFollowingFailed"));
      } else {
        setProfile((prev) => (prev ? { ...prev, hide_following: next } : prev));
      }
    }}
    className={`relative inline-flex h-7 w-12 items-center rounded-full transition ${
      hideFollowing ? "bg-[#057643]" : "bg-slate-300"
    }`}
    aria-label={t("profile.hideFollowing")}
  >
    <span
      className={`inline-block h-5 w-5 rounded-full bg-white shadow-md transition-transform ${
        hideFollowing ? "translate-x-6" : "translate-x-1"
      }`}
    />
  </button>
)}
</div>
        <button
          type="button"
          onClick={() => setFollowingOpen(false)}
          className="h-9 w-9 rounded-full hover:bg-slate-100 flex items-center justify-center text-xl"
          aria-label={t("capture.close")}
        >
          ×
        </button>
      </div>

      <div className="max-h-[65vh] overflow-y-auto">
    {hideFollowing && !isSelf ? (
    <div className="py-10 text-center text-slate-500">
      {t("profile.followingHidden")}
    </div>
  ) : followingLoading ? (
    <div className="py-10 flex justify-center">
      <Loader2 className="h-6 w-6 animate-spin text-slate-500" />
    </div>
  ) : following.length === 0 ? (
    <div className="py-10 text-center text-slate-500">
      {t("profile.notFollowing")}
    </div>
  ) : (
    <div className="divide-y divide-slate-100">
      {following.map((person) => {
        const name =
          person.display_name ?? person.username ?? t("profile.userFallback");

              return (
                <div
                  key={person.id}
                  onClick={() => {
                    setFollowingOpen(false);
                    navigate({
                      to: "/u/$id",
                      params: { id: person.id },
                    });
                  }}
                  className="w-full flex items-center gap-3 px-4 py-3 hover:bg-slate-50 text-left cursor-pointer"
                >
                  {person.avatar_url ? (
                    <img
                      src={person.avatar_url}
                      alt={name}
                      className="h-11 w-11 rounded-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="h-11 w-11 rounded-full bg-indigo-500 text-white flex items-center justify-center font-bold">
                      {name[0]?.toUpperCase()}
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <p className="font-semibold truncate">{name}</p>

                    {person.username && (
                      <p className="text-sm text-slate-500 truncate">
                        @{person.username}
                      </p>
                    )}
                  </div>
                  <button
  type="button"
  onClick={async (e) => {
  e.stopPropagation();

  if (!user || followingActionBusy === person.id) return;

  setFollowingActionBusy(person.id);

  const isCurrentlyFollowing = followingStatus.has(person.id);

  if (isCurrentlyFollowing) {
    const { error } = await supabase
      .from("follows")
      .delete()
      .eq("follower_id", user.id)
      .eq("following_id", person.id);

    if (error) {
      console.error("Unfollow error:", error);
      toast.error(t("profile.unfollowFailed"));
    } else {
      setFollowingStatus((prev) => {
        const next = new Set(prev);
        next.delete(person.id);
        return next;
      });

      toast.success(t("profile.unfollowed"));
    }
  } else {
    const { error } = await supabase
      .from("follows")
      .insert({
        follower_id: user.id,
        following_id: person.id,
      });

    if (error) {
      console.error("Follow error:", error);
      toast.error(t("profile.followFailed"));
    } else {
      setFollowingStatus((prev) => {
        const next = new Set(prev);
        next.add(person.id);
        return next;
      });

      toast.success(t("profile.followingToast"));
    }
  }

  setFollowingActionBusy(null);
}}
 className="shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700"
>
  {followingActionBusy === person.id ? (
    <Loader2 className="h-3.5 w-3.5 animate-spin" />
  ) : followingStatus.has(person.id) ? (
    t("profile.following")
  ) : (
    t("profile.follow")
  )}
</button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  </div>
)}
      <div className="mt-6 flex justify-center gap-1 border-b border-slate-200 overflow-hidden">
        {TABS.map((tabName) => (
          <button
            key={tabName}
            onClick={() => setTab(tabName)}
            className={`px-2 py-2 text-sm font-semibold border-b-2 -mb-px whitespace-nowrap transition ${
              tab === tabName
                ? "border-indigo-600 text-indigo-600"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
          {t(tabKey(tabName))}
          <span
            className={`ml-1 text-[11px] font-medium ${
              tab === tabName ? "text-indigo-500" : "text-slate-400"
            }`}
          >
            {tabCounts[tabName]}
          </span>
          </button>
        ))}
      </div>

      <div className="mt-5">
        {items.length === 0 ? (
          <div className="text-center py-12 text-slate-500 text-sm">
            {t("profile.emptyTab", { tab: t(tabKey(tab)).toLowerCase() })}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {items.map((p) => (
              <MediaActions
                key={p.id}
                postId={p.id}
                ownerId={p.user_id}
                mediaUrl={p.media_url}
                caption={p.caption}
                onDeleted={(id) => setPosts((prev) => prev.filter((x) => x.id !== id))}
              >
                <button
                  onClick={() => openAt(p.id)}
                  className="relative aspect-square bg-slate-100 rounded-xl overflow-hidden border border-slate-200 group"
                >
                  {p.media_type === "video" ? (
                    <>
                      {p.thumbnail_url ? (
                        <img
                          src={p.thumbnail_url}
                          alt={p.caption ?? t("profile.videoThumbAlt")}
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <video
                          src={p.media_url ? (p.media_url.includes("#") ? p.media_url : `${p.media_url}#t=0.001`) : undefined}
                          muted
                          playsInline
                          preload="metadata"
                          className="w-full h-full object-cover pointer-events-none bg-slate-900"
                        />
                      )}
                      <div className="absolute inset-0 flex items-center justify-center bg-black/20 group-hover:bg-black/30 transition">
                        <span className="h-12 w-12 rounded-full bg-black/60 flex items-center justify-center">
                          <Play className="h-6 w-6 text-white fill-white" />
                        </span>
                      </div>
                    </>
                  ) : (
                    <img
                      src={p.media_url}
                      alt={p.caption ?? t("profile.postAlt")}
                      className="w-full h-full object-cover"
                      loading="lazy"
                    />
                  )}
                </button>
              </MediaActions>
            ))}
          </div>
        )}
      </div>

      {fsOpen && fsItems.length > 0 && (
        <FullscreenVideoPlayer
          items={fsItems}
          startIndex={fsIndex}
          onClose={() => setFsOpen(false)}
          />
         )}

        {aboutOpen && (
  <div
    className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4 py-6"
    onClick={() => setAboutOpen(false)}
  >
    <div
      className="flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-[#19D66B] bg-[#005A35] shadow-xl"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex shrink-0 items-center justify-between border-b border-[#19D66B] px-5 py-4">
        <h2 className="text-lg font-bold text-white">{t("profile.about")}</h2>

        <button
          type="button"
          onClick={() => setAboutOpen(false)}
          aria-label={t("capture.close")}
          className="flex h-8 w-8 items-center justify-center rounded-full border border-[#19D66B] text-white hover:bg-[#003D25]"
        >
          ✕
        </button>
      </div>

      <div className="overflow-y-auto p-5">
        <div className="space-y-3">
          {([
            ["accountEdit.name", profile.display_name],
            ["accountEdit.about", profile.bio],
            ["accountEdit.country", profile.country],
            ["accountEdit.city", profile.city],
            ["accountEdit.website", profile.website],
            ["accountEdit.gender", profile.gender],
            ["accountEdit.age", profile.age != null ? String(profile.age) : null],
            ["accountEdit.language", profile.languages],
            ["accountEdit.maritalStatus", profile.marital_status],
            ["accountEdit.education", profile.education],
            ["accountEdit.profession", profile.profession],
            ["accountEdit.livingIn", profile.living_in],
            ["accountEdit.religion", profile.religion],
            ["accountEdit.dob", profile.dob],
            ...(profile.email && !profile.email_private
              ? [["accountEdit.email", profile.email]]
              : []),
          ] as [string, string | null][])
            .filter(([, value]) => value != null && String(value).trim() !== "")
            .map(([label, value]) => (
              <div
                key={label as string}
                className="rounded-xl border border-[#19D66B]/50 bg-[#003D25] px-3 py-2.5"
              >
                <div className="text-xs font-semibold text-[#7CFF3B]">
                  {t(label as string)}
                </div>

                <div className="mt-0.5 break-words whitespace-pre-wrap text-sm leading-6 text-white">
                  {String(value)}
                </div>
              </div>
            ))}
        </div>
      </div>
    </div>
  </div>
)}
    </Layout>
  );
}

function Stat({
  label,
  value,
  community = false,
likes = false,
locked = false,
}: {
  label: string;
  value: string;
  community?: boolean;
  likes?: boolean;
  locked?: boolean;
}) {
  const green = community || likes;

  return (
    <div
      className={`rounded-xl border p-3 text-center ${
        green
          ? "bg-[#057643] border-[#057643] text-white"
          : "bg-slate-50 border-slate-200"
      }`}
    >
      <div className="flex items-center justify-center gap-1">
  {likes ? (
    <Heart className="h-5 w-5 text-white" />
  ) : (
    <UsersRound className="h-5 w-5 text-white" />
  )}

  {locked && (
    <Lock className="h-3.5 w-3.5 text-white" />
  )}
</div>
      <div className={`mt-1 font-bold ${green ? "text-white" : ""}`}>
        {value}
      </div>

      <div
        className={`text-[11px] ${
          green ? "text-white/90" : "text-slate-500"
        }`}
      >
        {label}
      </div>
    </div>
  );
}
