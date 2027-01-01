import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Capacitor } from "@capacitor/core";
import { Layout } from "../components/Layout";
import { RoseGiftAction } from "@/components/coins/RoseGiftAction";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useProfileDirectory } from "@/hooks/use-profile-directory";
import { playSoftChime } from "@/lib/notification-sound";
import {
  Send,
  Search,
  ArrowLeft,
  Loader2,
  MessageCircle,
  Smile,
  Paperclip,
  Camera,
  Mic,
  Trash2,
  Images,
  MapPin,
  FileText,
  User as UserIcon,
  MoreVertical,
  Flag,
} from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Drawer,
  DrawerContent,
  DrawerTrigger,
  DrawerTitle,
} from "@/components/ui/drawer";
import { toast } from "sonner";
import { discardFailedChatUpload, moderateMedia } from "@/lib/moderation-bridge";
import { checkRequestWasAnswered } from "@/lib/chat-upload-cleanup";
import {
  AdultConfirmDialog,
  ReportMessageDialog,
  SensitiveMediaCover,
  useBlockState,
  useSensitiveFlag,
} from "@/components/ChatSafety";
import { useI18n } from "@/lib/i18n";
import { usePresenceState } from "@/lib/presence";
import {
  isPeerOnline,
  sortConversationsByPresence,
} from "@/lib/message-sorting";

// Capture a still frame from a video File as a JPEG Blob
async function captureChatVideoFrame(file: File, seekTo?: number): Promise<Blob | null> {
  return new Promise((resolveFrame) => {
    let settled = false;
    const resolve = (frame: Blob | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveFrame(frame);
    };
    // Some devices never fire the seek event; give up instead of hanging.
    const timer = setTimeout(() => resolve(null), 8000);
    try {
      const url = URL.createObjectURL(file);
      const v = document.createElement("video");

      v.muted = true;
      v.playsInline = true;
      v.preload = "auto";
      v.src = url;

      const cleanup = () => {
        try {
          URL.revokeObjectURL(url);
        } catch {}
      };

      v.onloadedmetadata = () => {
        const target =
          seekTo ??
          Math.min(1, Math.max(0.1, (v.duration || 2) * 0.25));

        try {
          v.currentTime = target;
        } catch {
          resolve(null);
          cleanup();
        }
      };

      v.onseeked = () => {
        try {
          const c = document.createElement("canvas");
          const w = v.videoWidth || 320;
          const h = v.videoHeight || 240;
          const scale = Math.min(1, 512 / Math.max(w, h));

          c.width = Math.max(1, Math.round(w * scale));
          c.height = Math.max(1, Math.round(h * scale));

          const ctx = c.getContext("2d");

          if (!ctx) {
            resolve(null);
            cleanup();
            return;
          }

          ctx.drawImage(v, 0, 0, c.width, c.height);

          c.toBlob(
            (b) => {
              resolve(b);
              cleanup();
            },
            "image/jpeg",
            0.8,
          );
        } catch {
          resolve(null);
          cleanup();
        }
      };

      v.onerror = () => {
        resolve(null);
        cleanup();
      };
    } catch {
      resolve(null);
    }
  });
}

export const Route = createFileRoute("/messages")({
  component: Messages,
  validateSearch: (s: Record<string, unknown>) => ({
    to: typeof s.to === "string" ? s.to : undefined,
  }),
});

type Msg = {
  id: string;
  sender_id: string;
  recipient_id: string;
  content: string;
  read_at: string | null;
  created_at: string;
};

type Profile = {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
};

function ReceivedTextCopyPopup({
  anchor,
  onCopy,
  onClose,
}: {
  anchor: HTMLElement;
  onCopy: () => void;
  onClose: () => void;
}) {
  const popupRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    const placePopup = () => {
      const popup = popupRef.current;
      if (!popup) return;
      const viewport = window.visualViewport;
      const x = viewport?.offsetLeft ?? 0;
      const y = viewport?.offsetTop ?? 0;
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      popup.style.maxWidth = `${Math.max(0, width - 16)}px`;
      popup.style.maxHeight = `${Math.max(0, height - 16)}px`;
      const bubble = anchor.getBoundingClientRect();
      const bounds = popup.getBoundingClientRect();
      const above = bubble.top - bounds.height - 8;
      const top = above >= y + 8 ? above : bubble.bottom + 8;
      setPosition({
        top: Math.max(y + 8, Math.min(top, y + height - bounds.height - 8)),
        left: Math.max(x + 8, Math.min(bubble.left, x + width - bounds.width - 8)),
      });
    };
    const dismissOutside = (event: PointerEvent) => {
      if (!popupRef.current?.contains(event.target as Node)) onClose();
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    placePopup();
    window.addEventListener("resize", placePopup);
    window.addEventListener("scroll", placePopup, true);
    window.visualViewport?.addEventListener("resize", placePopup);
    window.visualViewport?.addEventListener("scroll", placePopup);
    document.addEventListener("pointerdown", dismissOutside, true);
    document.addEventListener("keydown", dismissOnEscape);
    return () => {
      window.removeEventListener("resize", placePopup);
      window.removeEventListener("scroll", placePopup, true);
      window.visualViewport?.removeEventListener("resize", placePopup);
      window.visualViewport?.removeEventListener("scroll", placePopup);
      document.removeEventListener("pointerdown", dismissOutside, true);
      document.removeEventListener("keydown", dismissOnEscape);
    };
  }, [anchor, onClose]);

  return createPortal(
    <div
      ref={popupRef}
      role="menu"
      aria-label="Received message options"
      className="fixed z-[100] w-fit overflow-auto rounded-lg border border-slate-200 bg-white p-1 shadow-lg"
      style={{ top: position?.top ?? 0, left: position?.left ?? 0, visibility: position ? "visible" : "hidden" }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <button
        type="button"
        role="menuitem"
        onClick={onCopy}
        className="w-fit rounded-md px-3 py-2 text-left text-sm font-medium text-slate-800 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-[#006B3F]"
        >
        Copy
      </button>
    </div>,
    document.body,
  );
}

function SentMessagePopup({ anchor, children }: { anchor: HTMLElement | null; children: ReactNode }) {
  const popupRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    if (!anchor) return;
    const viewport = window.visualViewport;
    const placePopup = () => {
      const popup = popupRef.current;
      if (!popup) return;
      const x = viewport?.offsetLeft ?? 0;
      const y = viewport?.offsetTop ?? 0;
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      popup.style.maxWidth = `${Math.max(0, width - 16)}px`;
      popup.style.maxHeight = `${Math.max(0, height - 16)}px`;
      const bubble = anchor.getBoundingClientRect();
      const bounds = popup.getBoundingClientRect();
      const above = bubble.top - bounds.height - 8;
      const top = above >= y + 8 ? above : bubble.bottom + 8;
      setPosition({
        top: Math.max(y + 8, Math.min(top, y + height - bounds.height - 8)),
        left: Math.max(x + 8, Math.min(bubble.right - bounds.width, x + width - bounds.width - 8)),
      });
    };
    placePopup();
    const observer = new ResizeObserver(placePopup);
    observer.observe(anchor);
    observer.observe(popupRef.current!);
    window.addEventListener("resize", placePopup);
    window.addEventListener("scroll", placePopup, true);
    viewport?.addEventListener("resize", placePopup);
    viewport?.addEventListener("scroll", placePopup);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", placePopup);
      window.removeEventListener("scroll", placePopup, true);
      viewport?.removeEventListener("resize", placePopup);
      viewport?.removeEventListener("scroll", placePopup);
    };
  }, [anchor]);

  if (!anchor) return null;
  return createPortal(
    <div
      ref={popupRef}
      className="fixed z-[100] w-[120px] overflow-auto rounded-lg border border-[#19D66B]/40 bg-[#003D25] p-1 shadow-xl whitespace-pre-wrap"
      style={{ top: position?.top ?? 0, left: position?.left ?? 0, visibility: position ? "visible" : "hidden" }}
    >
      {children}
    </div>,
    document.body,
  );
}

function Messages() {
  const { user, loading } = useAuth();
  const { t } = useI18n();
  const navigate = useNavigate();
  const { to } = Route.useSearch();

  const [msgs, setMsgs] = useState<Msg[]>([]);
  const { profiles, cacheProfile, ensureProfiles } = useProfileDirectory();
  const statuses = usePresenceState();

  const [activePeer, setActivePeer] = useState<string | null>(to ?? null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [replyTo, setReplyTo] = useState<Msg | null>(null);
  const [editingMsg, setEditingMsg] = useState<Msg | null>(null);
  const [messageMenu, setMessageMenu] = useState<Msg | null>(null);
  const sentMenuAnchor = useRef<HTMLElement | null>(null);
  const [receivedCopyMenu, setReceivedCopyMenu] = useState<{
    message: Msg;
    anchor: HTMLElement;
  } | null>(null);
  const messagePressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const messageLongPressed = useRef(false);
  const receivedReplySwipe = useRef<{
    messageId: string;
    pointerId: number;
    startX: number;
    startY: number;
    direction: "pending" | "right" | "scroll";
    distance: number;
  } | null>(null);
  const [receivedSwipeOffset, setReceivedSwipeOffset] = useState<{
    messageId: string;
    distance: number;
  } | null>(null);

  const [loadingMsgs, setLoadingMsgs] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQ, setSearchQ] = useState("");
  const [searchResults, setSearchResults] = useState<Profile[]>([]);

  const endRef = useRef<HTMLDivElement>(null);
  const attachInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const documentInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const [attachOpen, setAttachOpen] = useState(false);
  const [adultDialogOpen, setAdultDialogOpen] = useState(false);
  const [reportMessageId, setReportMessageId] = useState<string | null>(null);
  const { blocked: peerBlocked, block: blockPeer, unblock: unblockPeer } = useBlockState(user?.id, activePeer);

  useEffect(() => {
    if (!loading && !user) navigate({ to: "/auth" });
  }, [loading, user, navigate]);

  useEffect(() => {
    if (!user) return;

    let alive = true;

    (async () => {
      setLoadingMsgs(true);

      const list: Msg[] = [];

      for (let from = 0; ; from += 1000) {
        const { data } = await supabase
          .from("messages")
          .select("*")
          .or(`sender_id.eq.${user.id},recipient_id.eq.${user.id}`)
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(from, from + 999);

        const page = (data ?? []) as Msg[];
        list.push(...page);

        if (page.length < 1000) break;
      }

      if (!alive) return;

      setMsgs(list);

      const ids = new Set<string>();

      list.forEach((m) => {
        ids.add(m.sender_id);
        ids.add(m.recipient_id);
      });

      if (to) ids.add(to);

      ids.delete(user.id);

      if (ids.size) {
        ensureProfiles(Array.from(ids));
      }

      setLoadingMsgs(false);
    })();

    return () => {
      alive = false;
    };
  }, [user, to, ensureProfiles]);

  useEffect(() => {
    if (!user) return;

    const handleNew = async (payload: any) => {
      const m = payload.new as Msg;

      if (m.sender_id !== user.id && m.recipient_id !== user.id) return;

      if (m.recipient_id === user.id && m.sender_id !== user.id) {
        playSoftChime(m.id);
      }

      setMsgs((prev) =>
        prev.some((x) => x.id === m.id) ? prev : [...prev, m],
      );

      const otherId =
        m.sender_id === user.id ? m.recipient_id : m.sender_id;

      ensureProfiles([otherId]);
    };

    const channel = supabase
      .channel(`messages-${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `recipient_id=eq.${user.id}`,
        },
        handleNew,
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `sender_id=eq.${user.id}`,
        },
        handleNew,
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user, ensureProfiles]);

  const baseConversations = useMemo(() => {
    if (!user) return [];

    const map = new Map<
      string,
      { peer: string; last: Msg; unread: number }
    >();

    for (const m of msgs) {
      const peer =
        m.sender_id === user.id ? m.recipient_id : m.sender_id;

      const cur = map.get(peer);

      const unread =
        !m.read_at && m.recipient_id === user.id ? 1 : 0;

      if (
        !cur ||
        new Date(m.created_at) > new Date(cur.last.created_at)
      ) {
        map.set(peer, {
          peer,
          last: m,
          unread: (cur?.unread ?? 0) + unread,
        });
      } else {
        map.set(peer, {
          ...cur,
          unread: cur.unread + unread,
        });
      }
    }

    return Array.from(map.values());
  }, [msgs, user]);

  // Online users from the shared presence channel (same data as OnlineUsers),
  // excluding myself. Realtime: updates as users join/leave.
  const onlinePeerIds = useMemo(
    () => Object.keys(statuses).filter((id) => id !== user?.id),
    [statuses, user],
  );

  useEffect(() => {
    if (onlinePeerIds.length) ensureProfiles(onlinePeerIds);
  }, [onlinePeerIds, ensureProfiles]);

  const onlineCount = onlinePeerIds.length;

  // Merge online users without an existing chat into the same list:
  // opened chat first, then online users, then offline — newest message first.
  const conversations = useMemo(() => {
    const known = new Set(baseConversations.map((c) => c.peer));
    const extras = onlinePeerIds
      .filter((id) => !known.has(id))
      .map((id) => ({ peer: id, last: null, unread: 0 }));
    return sortConversationsByPresence(
      [...baseConversations, ...extras],
      statuses,
      activePeer,
    );
  }, [baseConversations, onlinePeerIds, statuses, activePeer]);

  const thread = useMemo(() => {
    if (!user || !activePeer) return [];

    return msgs.filter(
      (m) =>
        (m.sender_id === user.id &&
          m.recipient_id === activePeer) ||
        (m.sender_id === activePeer &&
          m.recipient_id === user.id),
    );
  }, [msgs, user, activePeer]);

  useEffect(() => {
    endRef.current?.scrollIntoView({
      behavior: "auto",
      block: "end",
    });
  }, [thread.length, activePeer]);

  useEffect(() => {
    if (!user || !activePeer) return;

    const unreadIds = thread
      .filter(
        (m) =>
          m.recipient_id === user.id && !m.read_at,
      )
      .map((m) => m.id);

    if (!unreadIds.length) return;

    supabase
      .from("messages")
      .update({ read_at: new Date().toISOString() })
      .in("id", unreadIds)
      .then(({ error }) => {
        if (!error) {
          const now = new Date().toISOString();

          setMsgs((prev) =>
            prev.map((m) =>
              unreadIds.includes(m.id)
                ? { ...m, read_at: now }
                : m,
            ),
          );
        }
      });
  }, [user, activePeer, thread]);

  useEffect(() => {
    if (!searchOpen) return;

    const q = searchQ.trim();

    if (!q) {
      setSearchResults([]);
      return;
    }

    const t = setTimeout(async () => {
      const safe = q
        .replace(/[,()\\*%"]/g, "")
        .slice(0, 100);

      if (!safe) {
        setSearchResults([]);
        return;
      }

      const { data } = await supabase
        .from("profiles")
        .select(
          "id, username, display_name, avatar_url",
        )
        .or(
          `username.ilike.%${safe}%,display_name.ilike.%${safe}%`,
        )
        .limit(15);

      setSearchResults(
        ((data ?? []) as Profile[]).filter(
          (p) => p.id !== user?.id,
        ),
      );
    }, 250);

    return () => clearTimeout(t);
  }, [searchQ, searchOpen, user]);

  const sendContent = async (content: string): Promise<boolean> => {
    if (!user || !activePeer) return false;

    content = content.trim();

    if (!content) return false;

    if (peerBlocked) {
      toast.error(t("msg.block.cantSend"));
      return false;
    }

    setBusy(true);

    const { data, error } = await supabase
      .from("messages")
      .insert({
        sender_id: user.id,
        recipient_id: activePeer,
        content,
      })
      .select()
      .single();

    setBusy(false);

    if (error || !data) {
      toast.error(t("msg.sendFailed", { reason: error?.message ?? t("msg.noData") }));
      return false;
    }

    setMsgs((prev) =>
      prev.some((x) => x.id === data.id)
        ? prev
        : [...prev, data as Msg],
    );
    return true;
  };

  const editMessage = async () => {
    if (!editingMsg || !user || !text.trim()) return;

    const updatedContent = text.trim();
    setBusy(true);

    const { error } = await supabase
      .from("messages")
      .update({ content: updatedContent })
      .eq("id", editingMsg.id)
      .eq("sender_id", user.id);

    setBusy(false);

    if (error) {
    console.error("Edit message error:", error);
    toast.error(t("msg.editFailed", { reason: error.message }));
    return;
   }
    setMsgs((prev) =>
      prev.map((m) =>
        m.id === editingMsg.id
          ? { ...m, content: updatedContent }
          : m,
      ),
    );
    setEditingMsg(null);
    setText("");
    setMessageMenu(null);
    toast.success(t("msg.updated"));
  };

  const deleteTextMessage = async (m: Msg) => {
    if (!user || m.sender_id !== user.id) return;
    if (!window.confirm(t("msg.deleteConfirm"))) return;

    const { error } = await supabase
      .from("messages")
      .delete()
      .eq("id", m.id)
      .eq("sender_id", user.id);

    if (error) {
      toast.error(t("msg.deleteFailed"));
      return;
    }

    setMsgs((prev) => prev.filter((x) => x.id !== m.id));
    setMessageMenu(null);
    if (editingMsg?.id === m.id) {
      setEditingMsg(null);
      setText("");
    }
    toast.success(t("msg.deleted"));
  };

  const copyTextMessage = async (m: Msg) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(m.content);
      } else {
        const el = document.createElement("textarea");
        el.value = m.content;
        el.style.position = "fixed";
        el.style.opacity = "0";
        document.body.appendChild(el);
        el.select();
        document.execCommand("copy");
        el.remove();
      }
      toast.success(t("msg.copied"));
    } catch {
      toast.error(t("msg.textCopyFailed"));
    }
    setMessageMenu(null);
  };

  const startEditingMessage = (m: Msg) => {
    setEditingMsg(m);
    setText(m.content);
    setReplyTo(null);
    setMessageMenu(null);
  };
  const openReceivedCopyMenu = (m: Msg, target: HTMLElement) => {
    if (m.sender_id === user?.id || m.content.startsWith("mm://")) return;
    setReceivedCopyMenu({ message: m, anchor: target });
  };

  const send = async () => {
    if (editingMsg) {
      await editMessage();
      return;
    }

    const rawText = text.trim();

    if (!rawText) return;

    let content = rawText;

    if (replyTo) {
      const replyText = replyTo.content.startsWith("mm://")
        ? t("msg.photo")
        : replyTo.content.slice(0, 120);

      content = `↪ Replying to: ${replyText}\n${rawText}`;
    }

   const textarea = document.querySelector<HTMLTextAreaElement>(
  "textarea[data-message-input]",
   );

   setText("");
  if (textarea) {
    textarea.style.height = "auto";
  }

  const sent = await sendContent(content);
  if (sent) setReplyTo(null);

  requestAnimationFrame(() => {
  textarea?.focus();
});
  };

  const shareLocation = () => {
    setAttachOpen(false);

    if (!navigator.geolocation) {
      toast.error(t("msg.locationUnsupported"));
      return;
    }

    toast.message(t("msg.gettingLocation"));

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords;

        const url = `https://maps.google.com/?q=${latitude},${longitude}`;

        await sendContent(`📍 My location: ${url}`);
      },
      () => toast.error(t("msg.locationFailed")),
      {
        enableHighAccuracy: true,
        timeout: 10000,
      },
    );
  };

  const shareContact = async () => {
    setAttachOpen(false);

    const name = window.prompt(t("msg.contactName"));

    if (!name) return;

    const phone = window.prompt(t("msg.phoneNumber"));

    if (!phone) return;

    await sendContent(
      `👤 Contact\nName: ${name}\nPhone: ${phone}`,
    );
  };

  const [
    pending,
    setPending,
  ] = useState<{
    file: File;
    url: string;
    kind: "image" | "video" | "audio" | "file";
  } | null>(null);

  const kindOf = (
    file: File,
  ): "image" | "video" | "audio" | "file" => {
    if (file.type.startsWith("image/")) return "image";
    if (file.type.startsWith("video/")) return "video";
    if (file.type.startsWith("audio/")) return "audio";
    return "file";
  };

  const queueFile = (file: File) => {
    if (pending) {
      URL.revokeObjectURL(pending.url);
    }

    setPending({
      file,
      url: URL.createObjectURL(file),
      kind: kindOf(file),
    });
  };

  const cancelPending = () => {
    if (pending) {
      URL.revokeObjectURL(pending.url);
    }

    setPending(null);
  };

  const confirmSendPending = async () => {
    if (!pending || !user || !activePeer) return;

    const { file, kind } = pending;

    setBusy(true);

    try {
      const ext = file.name.split(".").pop() || "bin";

      const path = `${user.id}/${Date.now()}-${Math.random()
        .toString(36)
        .slice(2)}.${ext}`;

      const { error: upErr } = await supabase.storage
        .from("message-media")
        .upload(path, file, {
          contentType: file.type,
          upsert: false,
        });

      if (upErr) throw upErr;

      // Every attachment is checked: photos and videos by the safety check,
      // voice notes and documents to confirm they are not a photo or video.
      {
        let framePath: string | null = null;

        if (kind === "video") {
          toast.message(t("msg.checkingVideo"));

          const frame =
            (await captureChatVideoFrame(file)) ??
            (await captureChatVideoFrame(file, 0.01));

          if (frame) {
            framePath = `${user.id}/frames/${Date.now()}-${Math.random()
              .toString(36)
              .slice(2)}.jpg`;

            const frameFile = new File(
              [frame],
              "frame.jpg",
              { type: "image/jpeg" },
            );

            const { error: fErr } =
              await supabase.storage
                .from("message-media")
                .upload(framePath, frameFile, {
                  contentType: "image/jpeg",
                  upsert: false,
                });

            if (fErr) framePath = null;
          }
        }

        const removeUploaded = async (error: unknown) => {
          // No answer means the check may still be running: the file is left
          // for the server's later clean-up instead of being removed now.
          if (!checkRequestWasAnswered(error)) return;
          await discardFailedChatUpload(framePath ? [path, framePath] : [path]);
        };

        let verdict: Awaited<ReturnType<typeof moderateMedia>>;

        try {
          verdict = await moderateMedia({
            bucket: "message-media",
            path,
            mediaType: kind === "image" || kind === "video" ? kind : "file",
            surface: kind === "image" ? "chat_image" : kind === "video" ? "chat_video" : "other",
            framePath,
            recipientId: activePeer,
          });
        } catch (error) {
          // The check could not run: hold the file, never send it unchecked.
          await removeUploaded(error);
          toast.error(t("msg.checkFailed"), { duration: 6000 });
          return;
        }

        if (framePath) {
          try {
            await supabase.storage
              .from("message-media")
              .remove([framePath]);
          } catch {}
        }

        if (!verdict.safe && verdict.status === "unchecked") {
          // Held: the file stays in the composer so the user can try again.
          toast.error(t("msg.checkFailed"), { duration: 6000 });
          return;
        }

        if (!verdict.safe && verdict.status === "wrong_type") {
          toast.error(t("msg.wrongType"), { duration: 6000 });
          cancelPending();
          return;
        }

        if (!verdict.safe && verdict.status === "adult_required") {
          if (verdict.who === "sender") {
            toast.message(t("msg.adult.requiredToSend"), { duration: 6000 });
            setAdultDialogOpen(true);
          } else {
            toast.error(t("msg.adult.recipientNotConfirmed"), { duration: 6000 });
          }
          return;
        }

        if (!verdict.safe) {
          toast.error(
            t("msg.blocked", { kind: t(kind === "image" ? "msg.kind.image" : "msg.kind.video"), reason: verdict.reason ?? t("media.inappropriate") }),
            { duration: 6000 },
          );

          cancelPending();
          return;
        }
      }

      const sent = await sendContent(`mm://${path}`);

      if (sent) cancelPending();
    } catch {
      toast.error(t("msg.uploadFailed"));
    } finally {
      setBusy(false);
    }
  };

  const [recording, setRecording] =
    useState(false);

  const [recordSecs, setRecordSecs] =
    useState(0);

  const recorderRef =
    useRef<MediaRecorder | null>(null);

  const chunksRef =
    useRef<Blob[]>([]);

  const streamRef =
    useRef<MediaStream | null>(null);

  const timerRef =
    useRef<ReturnType<typeof setInterval> | null>(
      null,
    );

  const cancelledRef =
    useRef(false);

  const pickMime = () => {
    const candidates = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4",
      "audio/ogg",
    ];

    if (typeof MediaRecorder === "undefined") {
      return "";
    }

    const MR =
      MediaRecorder as unknown as {
        isTypeSupported?: (t: string) => boolean;
      };

    for (const m of candidates) {
      if (MR.isTypeSupported?.(m)) {
        return m;
      }
    }

    return "";
  };

  const cleanupRecorder = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    streamRef.current
      ?.getTracks()
      .forEach((t) => t.stop());

    streamRef.current = null;
    recorderRef.current = null;
    chunksRef.current = [];

    setRecording(false);
    setRecordSecs(0);
  };

  const uploadAndSendVoice = async (
    blob: Blob,
    mime: string,
  ) => {
    if (!user || !activePeer) return;

    setBusy(true);

    try {
      const ext = mime.includes("mp4")
        ? "m4a"
        : mime.includes("ogg")
          ? "ogg"
          : "webm";

      const path = `${user.id}/voice-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2)}.${ext}`;

      const file = new File(
        [blob],
        path.split("/").pop()!,
        {
          type: mime || "audio/webm",
        },
      );

      const { error: upErr } =
        await supabase.storage
          .from("message-media")
          .upload(path, file, {
            contentType: file.type,
            upsert: false,
          });

      if (upErr) throw upErr;

      // Confirms the recording really is a voice note before it is sent.
      let verdict: Awaited<ReturnType<typeof moderateMedia>>;

      try {
        verdict = await moderateMedia({
          bucket: "message-media",
          path,
          mediaType: "file",
          surface: "other",
          recipientId: activePeer,
        });
      } catch (error) {
        if (checkRequestWasAnswered(error)) await discardFailedChatUpload([path]);
        toast.error(t("msg.checkFailed"), { duration: 6000 });
        return;
      }

      if (!verdict.safe) {
        toast.error(
          t(verdict.status === "unchecked" ? "msg.checkFailed" : "msg.voiceFailed"),
          { duration: 6000 },
        );
        return;
      }

      await sendContent(`mm://${path}`);
    } catch {
      toast.error(t("msg.voiceFailed"));
    } finally {
      setBusy(false);
    }
  };

  const startRecording = async () => {
    if (!user || !activePeer) return;

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      toast.error(
        t("msg.voiceUnsupported"),
      );
      return;
    }

    try {
      const stream =
        await navigator.mediaDevices.getUserMedia({
          audio: true,
        });

      streamRef.current = stream;

      const mime = pickMime();

      const mr = mime
        ? new MediaRecorder(stream, {
            mimeType: mime,
          })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      cancelledRef.current = false;

      mr.ondataavailable = (e) => {
        if (e.data.size > 0) {
          chunksRef.current.push(e.data);
        }
      };

      mr.onstop = () => {
        const actualMime =
          mr.mimeType || "audio/webm";

        const blob = new Blob(chunksRef.current, {
          type: actualMime,
        });

        const wasCancelled =
          cancelledRef.current;

        cleanupRecorder();

        if (
          wasCancelled ||
          blob.size === 0
        ) {
          return;
        }

        void uploadAndSendVoice(
          blob,
          actualMime,
        );
      };

      recorderRef.current = mr;

      mr.start();

      setRecording(true);
      setRecordSecs(0);

      timerRef.current = setInterval(
        () => setRecordSecs((s) => s + 1),
        1000,
      );
    } catch {
      toast.error(t("msg.micDenied"));
      cleanupRecorder();
    }
  };

  const stopAndSendRecording = () => {
    if (!recorderRef.current) return;

    cancelledRef.current = false;

    try {
      recorderRef.current.stop();
    } catch {
      cleanupRecorder();
    }
  };

  const cancelRecording = () => {
    if (!recorderRef.current) {
      cleanupRecorder();
      return;
    }

    cancelledRef.current = true;

    try {
      recorderRef.current.stop();
    } catch {
      cleanupRecorder();
    }
  };

  useEffect(
    () => () => cleanupRecorder(),
    [],
  );

  const fmtSecs = (s: number) =>
    `${Math.floor(s / 60)}:${String(
      s % 60,
    ).padStart(2, "0")}`;

  const peerName = (id: string) => {
    const p = profiles[id];

     return (
      p?.display_name ??
      p?.username ??
      t("msg.userFallback")
    );
  };

  if (loading || !user) {
    return (
      <Layout>
        <div className="flex justify-center py-20 text-slate-400">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      </Layout>
    );
  }

  return (
    <Layout
      hideMobileNav={!!activePeer}
      fullScreenMobile={!!activePeer}
      viewportBoundMobile={!activePeer}
    >
      <div
        className={`touch-none bg-[#f7faf8] border border-[#19D66B]/30 shadow-lg overflow-hidden flex flex-col md:flex-row md:rounded-2xl ${
          activePeer
            ? "h-[100dvh] min-h-0"
            : "h-[calc(100dvh-68px-56px)] rounded-2xl"
        } md:h-[calc(100vh-4rem)] md:min-h-[600px]`}
      >
          <aside
          className={`md:w-80 md:border-r border-slate-200 min-h-0 flex-col ${
            activePeer ? "hidden md:flex" : "flex"
          } flex-1 md:flex-none`}
        >


          {searchOpen && (
            <div className="p-3 border-b border-slate-200">
              <input
                autoFocus
                value={searchQ}
                onChange={(e) =>
                  setSearchQ(e.target.value)
                }
                placeholder={t("msg.searchUsers")}
                className="w-full h-9 px-3 rounded-full bg-white border border-[#19D66B]/15 shadow-[0_2px_8px_rgba(0,61,37,0.06)] text-sm focus:outline-none focus:ring-2 focus:ring-[#19D66B]/40 focus:border-[#19D66B]/30 transition-all duration-200"
              />

              {searchResults.length > 0 && (
                <ul className="mt-2 max-h-60 overflow-y-auto space-y-1">
                  {searchResults.map((p) => (
                    <li key={p.id}>
                      <button
                        onClick={() => {
                          cacheProfile(p);
                          setActivePeer(p.id);
                          setSearchOpen(false);
                          setSearchQ("");
                        }}
                        className="w-full text-left px-2 py-2 rounded-xl hover:bg-[#F0FBF4] active:bg-[#DFF7E8] hover:shadow-[0_2px_8px_rgba(0,61,37,0.06)] transition-all duration-200 flex items-center gap-2"
                      >
                        <Avatar p={p} />

                        <span className="text-sm font-medium truncate">
                          {p.display_name ??
                            p.username ??
                            t("msg.userFallback")}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain"
            style={{
              WebkitOverflowScrolling:
                "touch",
            }}
          >
            <div className="pointer-events-none absolute inset-0 overflow-hidden">
              <div className="absolute -top-24 -left-24 h-72 w-72 rounded-full bg-[#19D66B]/10 blur-3xl" />
              <div className="absolute top-1/3 -right-24 h-80 w-80 rounded-full bg-[#7CFF3B]/5 blur-3xl" />
              <div className="absolute bottom-0 left-1/3 h-64 w-64 rounded-full bg-[#005A35]/5 blur-3xl" />
            </div>

            <div className="sticky top-0 z-10 flex items-center justify-between px-3 py-2 bg-[#f7faf8]/95 backdrop-blur border-b border-slate-100">
              <span className="inline-flex items-center gap-1.5 rounded-md bg-[#BDECCF] px-2 py-0.5 text-[11px] font-semibold text-[#006B38]">
                <span className="h-2 w-2 rounded-full bg-[#19D66B]" />
                {t("msg.onlineNow", { count: onlineCount })}
              </span>
              <span className="text-xs font-semibold text-slate-500">
                {t("msg.recentChats")}
              </span>
              <button
                onClick={() => setSearchOpen((o) => !o)}
                className="h-8 w-8 rounded-full bg-[#0B8F50] hover:bg-[#087A43] flex items-center justify-center text-white"
                aria-label={t("msg.newChat")}
              >
                <Search className="h-4 w-4" />
              </button>
            </div>

            {loadingMsgs ? (
              <div className="flex justify-center py-8 text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
            ) : conversations.length === 0 ? (
              <p className="text-center text-sm text-slate-500 py-8 px-4">
                {t("msg.noConversations")}
              </p>
            ) : (
              <ul>
                {conversations.map((c) => {
                  const p = profiles[c.peer];
                  const online = isPeerOnline(statuses, c.peer);

                  return (
                    <li key={c.peer}>
                      <button
                        onClick={() =>
                          setActivePeer(c.peer)
                        }
                        className={`w-full text-left px-3 py-3 flex items-center gap-3 border-b border-slate-100 hover:bg-slate-50 ${
                          activePeer === c.peer
                            ? "bg-gradient-to-r from-[#DFF7E8] via-[#EAFBF0] to-white border-l-4 border-[#19D66B] shadow-[inset_0_0_18px_rgba(25,214,107,0.08),_0_3px_10px_rgba(0,61,37,0.06)]"
                            : ""
                        }`}
                      >
                        <div className="relative shrink-0">
                          <div className="rounded-full p-[1.5px] bg-gradient-to-br from-[#19D66B]/70 via-[#006B3F] to-[#003D25]">
                            <div className="rounded-full bg-[#f7faf8] p-[1px]">
                              <Avatar p={p} />
                            </div>
                          </div>

                          {online && (
                            <span
                              className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-[#00FF66] border-2 border-[#f7faf8] shadow-[0_0_8px_rgba(0,255,102,0.75)]"
                              aria-label={t("msg.online")}
                            />
                          )}
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="font-semibold text-sm truncate flex-1">
                              {peerName(c.peer)}
                            </p>

                            {c.last && (
                              <span className="text-[10px] text-slate-400 shrink-0">
                                {new Date(
                                  c.last.created_at,
                                ).toLocaleDateString()}
                              </span>
                            )}
                          </div>

                          {c.last ? (
                            <p className="text-xs text-slate-500 truncate">
                              {c.last.sender_id ===
                              user.id
                                ? t("msg.you")
                                : ""}
                              {c.last.content}
                            </p>
                          ) : (
                            <p className="text-xs text-[#006B3F] italic truncate">
                              {t("msg.startChat")}
                            </p>
                          )}
                        </div>

                        {c.unread > 0 && (
                          <span className="h-5 min-w-5 px-1.5 rounded-full bg-[#19D66B] text-[#003D25] text-[10px] font-bold flex items-center justify-center shadow-[0_0_10px_rgba(25,214,107,0.45)] ring-1 ring-[#7CFF3B]/30">
                            {c.unread}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>

        <section
          className={`flex-1 min-h-0 min-w-0 flex-col ${
            activePeer
              ? "flex bg-[#edf0e4]"
              : "hidden md:flex"
          }`}
        >
          {activePeer ? (
            <>
              <header className="shrink-0 bg-[#edf0e4] px-2 pt-1.5 pb-1.5 md:px-2">
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1 rounded-full bg-[#075E54] text-white flex items-center gap-2 px-2.5 py-1 shadow-sm ring-1 ring-[#19D66B]/40">
                    <button
                      onClick={() =>
                        setActivePeer(null)
                      }
                      className="md:hidden h-9 w-9 rounded-full hover:bg-white/20 active:bg-white/30 flex items-center justify-center text-white shrink-0 transition-all duration-200 hover:scale-105 active:scale-95"
                      aria-label={t("msg.back")}
                    >
                      <ArrowLeft className="h-6 w-6" />
                    </button>
                     <Link
                      to="/u/$id"
                      params={{ id: activePeer }}
                      className="relative shrink-0 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7CFF3B]"
                      aria-label={t("msg.openProfile", { name: peerName(activePeer) })}
                    >
                      <div className="rounded-full p-[2px] bg-gradient-to-br from-[#7CFF3B] via-[#19D66B] to-[#003D25] shadow-[0_0_16px_rgba(25,214,107,0.42)] w-fit h-fit">
                        <div className="rounded-full bg-[#075E54] p-[1px]">
                          <Avatar
                            p={profiles[activePeer]}
                            size="h-10 w-10 text-sm"
                          />
                        </div>
                      </div>
                    </Link>

                    <div className="flex-1 min-w-0 leading-tight pr-3">
                      <p className="font-bold text-[18px] leading-5 truncate">
                        {peerName(activePeer)}
                      </p>

                      <p className="text-[11px] leading-4 text-[#B8FFC9] flex items-center gap-1 font-medium tracking-wide">
                        {isPeerOnline(statuses, activePeer) ? (
                          <>
                            <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            Online
                          </>
                        ) : (
                          "Offline"
                        )}
                      </p>
                    </div>

                    <RoseGiftAction recipientId={activePeer} variant="chat" />
                    <Popover>
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          className="h-9 w-9 shrink-0 rounded-full flex items-center justify-center text-white hover:bg-white/20"
                          aria-label={t("msg.chatOptions")}
                        >
                          <MoreVertical className="h-5 w-5" />
                        </button>
                      </PopoverTrigger>
                      <PopoverContent align="end" className="w-44 p-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const last = [...thread]
                              .reverse()
                              .find((m) => m.sender_id === activePeer);
                            if (!last) {
                              toast.message(t("msg.report.nothing"));
                              return;
                            }
                            setReportMessageId(last.id);
                          }}
                          className="w-full rounded-lg px-3 py-2 text-left text-sm font-medium text-slate-800 hover:bg-slate-100"
                        >
                          {t("msg.report.action")}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (peerBlocked) {
                              const ok = await unblockPeer();
                              if (ok) toast.success(t("msg.block.undone"));
                              else toast.error(t("msg.block.failed"));
                              return;
                            }
                            if (!window.confirm(t("msg.block.confirm", { name: peerName(activePeer) }))) return;
                            const ok = await blockPeer();
                            if (ok) toast.success(t("msg.block.done"));
                            else toast.error(t("msg.block.failed"));
                          }}
                          className="w-full rounded-lg px-3 py-2 text-left text-sm font-medium text-red-600 hover:bg-slate-100"
                        >
                          {peerBlocked ? t("msg.block.unblock") : t("msg.block.action")}
                        </button>
                      </PopoverContent>
                    </Popover>
                  </div>
                </div>
              </header>

              <div
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain bg-[#edf0e4] relative"
                style={{
                  WebkitOverflowScrolling:
                    "touch",
                }}
              >
                <div className="min-h-full flex flex-col p-4 space-y-2 relative z-10">
                  {thread.length === 0 ? (
                    <div className="flex-1" />
                  ) : (
                    thread.map((m) => {
                      const mine =
                        m.sender_id === user.id;

                      return (
                        <div
                          key={m.id}
                          className={`flex ${
                            mine
                              ? "justify-end"
                              : "justify-start"
                          }`}
                        >
                          <div
                            onContextMenu={(e) => {
                         if (m.content.startsWith("mm://")) return;
                         e.preventDefault();
                        if (mine) {
                          sentMenuAnchor.current = e.currentTarget;
                          setMessageMenu(m);
                        }
                        else openReceivedCopyMenu(m, e.currentTarget);
                        }}
                         onPointerDown={(e) => {
                         if (m.content.startsWith("mm://")) return;
                          if (!mine && e.isPrimary && e.pointerType !== "mouse") {
                            receivedReplySwipe.current = {
                              messageId: m.id,
                              pointerId: e.pointerId,
                              startX: e.clientX,
                              startY: e.clientY,
                              direction: "pending",
                              distance: 0,
                            };
                          }
                          const target = e.currentTarget;
                          messageLongPressed.current = false;
                         if (messagePressTimer.current) clearTimeout(messagePressTimer.current);

                          messagePressTimer.current = setTimeout(() => {
                          messageLongPressed.current = true;
                          if (!mine) receivedReplySwipe.current = null;

                        if (mine) {
                          sentMenuAnchor.current = target;
                          setMessageMenu(m);
                        }
                        else openReceivedCopyMenu(m, target);
                          }, 500);
                           }}
                            onPointerMove={(e) => {
                              const swipe = receivedReplySwipe.current;
                              if (mine || !swipe || swipe.messageId !== m.id || swipe.pointerId !== e.pointerId) return;
                              const dx = e.clientX - swipe.startX;
                              const dy = e.clientY - swipe.startY;
                              if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
                              if (messagePressTimer.current) {
                                clearTimeout(messagePressTimer.current);
                                messagePressTimer.current = null;
                              }
                              if (swipe.direction === "pending") {
                                swipe.direction = dx > 0 && dx > Math.abs(dy) * 1.25 ? "right" : "scroll";
                                if (swipe.direction === "right") {
                                  e.currentTarget.setPointerCapture(e.pointerId);
                                }
                              }
                              if (swipe.direction !== "right") return;
                              swipe.distance = Math.max(0, Math.min(dx, 84));
                              setReceivedSwipeOffset({ messageId: m.id, distance: swipe.distance });
                            }}
                            onPointerUp={(e) => {
                              const swipe = receivedReplySwipe.current;
                              if (!mine && swipe?.messageId === m.id && swipe.pointerId === e.pointerId) {
                                if (swipe.direction === "right" && swipe.distance >= 56) setReplyTo(m);
                                receivedReplySwipe.current = null;
                                setReceivedSwipeOffset(null);
                              }
                              if (messagePressTimer.current) {
                                clearTimeout(messagePressTimer.current);
                                messagePressTimer.current = null;
                              }
                            }}
                            onPointerLeave={(e) => {
                              if (!mine && e.currentTarget.hasPointerCapture(e.pointerId)) return;
                              if (!mine && receivedReplySwipe.current?.messageId === m.id) {
                                receivedReplySwipe.current = null;
                                setReceivedSwipeOffset(null);
                              }
                              if (messagePressTimer.current) {
                                clearTimeout(messagePressTimer.current);
                                messagePressTimer.current = null;
                              }
                            }}
                            onPointerCancel={() => {
                           if (!mine && receivedReplySwipe.current?.messageId === m.id) {
                             receivedReplySwipe.current = null;
                             setReceivedSwipeOffset(null);
                           }
                           if (messagePressTimer.current) {
                           clearTimeout(messagePressTimer.current);
                           messagePressTimer.current = null;
                          }
                          }}
                            style={!mine && !m.content.startsWith("mm://") ? {
                              touchAction: "pan-y pinch-zoom",
                              translate: `${receivedSwipeOffset?.messageId === m.id ? receivedSwipeOffset.distance : 0}px 0`,
                              transition: receivedSwipeOffset?.messageId === m.id ? "none" : undefined,
                            } : undefined}
                            className={`relative min-w-0 max-w-[78%] [overflow-wrap:anywhere] ${
                              m.content.startsWith(
                                "mm://",
                              )
                                ? "px-1 py-1"
                                : "px-3 py-2"
                            } rounded-2xl text-[15px] whitespace-pre-wrap break-words transition-all duration-200 hover:-translate-y-[1px] ${
                              mine
                                ? "bg-gradient-to-br from-[#006B3F] via-[#005A35] to-[#003D25] text-white rounded-2xl rounded-br-md shadow-[0_3px_10px_rgba(0,90,53,0.24)] ring-1 ring-[#19D66B]/20"
                                : "bg-gradient-to-br from-white via-white to-[#f4faf6] text-slate-800 border border-[#dce8e1] rounded-2xl rounded-bl-md shadow-[0_3px_10px_rgba(0,0,0,0.06)]"
                            }`}
                          >
                            {m.content.startsWith(
                              "mm://",
                            ) ? (
                              <div className="relative">
                                <MessageAttachment
                                  path={m.content.slice(
                                    5,
                                  )}
                                  messageId={m.id}
                                  viewerId={user.id}
                                  onReport={
                                    mine
                                      ? undefined
                                      : () => setReportMessageId(m.id)
                                  }
                                  onDeleted={() =>
                                    setMsgs((prev) =>
                                      prev.filter(
                                        (msg) =>
                                          msg.id !==
                                          m.id,
                                      ),
                                    )
                                  }
                                  onReply={() =>
                                    setReplyTo(m)
                                  }
                                />

                                <div className="absolute bottom-0 right-0 flex items-center gap-0.5 rounded-full bg-black/35 px-1.5 py-0.5 text-[10px] leading-none text-white">
                                  <span>
                                    {new Date(
                                      m.created_at,
                                    ).toLocaleTimeString(
                                      [],
                                      {
                                        hour: "2-digit",
                                        minute: "2-digit",
                                      },
                                    )}
                                  </span>

                                  {mine && (
                                    <span
                                      className={`text-[13px] font-semibold leading-none ${
                                        m.read_at
                                          ? "text-[#7CFF3B]"
                                          : "text-white/75"
                                      }`}
                                       aria-label={
                                        m.read_at
                                          ? t("msg.read")
                                          : t("msg.sent")
                                      }
                                    >
                                      ✓
                                    </span>
                                  )}
                                </div>
                              </div>
                            ) : (
                              m.content
                            )}

                            <div
                              className={`${
                                m.content.startsWith(
                                  "mm://",
                                )
                                  ? "hidden"
                                  : "mt-1 flex"
                              } items-center justify-end gap-0.5 text-[10px] opacity-90 ${
                                mine
                                  ? "text-white/70"
                                  : "text-slate-400"
                              }`}
                            >
                              <span>
                                {new Date(
                                  m.created_at,
                                ).toLocaleTimeString(
                                  [],
                                  {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  },
                                )}
                              </span>

                              {mine && (
                                <span
                                  className={`text-[13px] font-semibold leading-none ${
                                    m.read_at
                                      ? "text-[#7CFF3B]"
                                      : "text-white/60"
                                  }`}
                                  aria-label={
                                    m.read_at
                                      ? t("msg.read")
                                       : t("msg.sent")
                                  }
                                >
                                  ✓
                                </span>
                              )}
                            </div>

                            {mine && !m.content.startsWith("mm://") && messageMenu?.id === m.id && (
                             <SentMessagePopup anchor={sentMenuAnchor.current}>
                                <button
                                  type="button"
                                  onPointerDown={(e) => e.stopPropagation()}
                                  onClick={() => void copyTextMessage(m)}
                                  className="w-full rounded-lg px-3 py-2 text-left text-sm font-medium text-white hover:bg-white/10"
                                >
                                  Copy
                                </button>
                                {!mine && (
                                  <button
                                    type="button"
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onClick={() => {
                                      setReplyTo(m);
                                      setMessageMenu(null);
                                    }}
                                    className="w-full rounded-lg px-3 py-2 text-left text-sm font-medium text-white hover:bg-white/10"
                                  >
                                    {t("msg.reply")}
                                  </button>
                                )}
                                {!mine && (
                                  <button
                                    type="button"
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onClick={() => {
                                      setReportMessageId(m.id);
                                      setMessageMenu(null);
                                    }}
                                    className="w-full rounded-lg px-3 py-2 text-left text-sm font-medium text-red-300 hover:bg-white/10"
                                  >
                                    {t("msg.report.action")}
                                  </button>
                                )}
                                {mine && (
                                  <>
                                    <button
                                      type="button"
                                      onPointerDown={(e) => e.stopPropagation()}
                                      onClick={() => startEditingMessage(m)}
                                      className="w-full rounded-lg px-3 py-2 text-left text-sm font-medium text-white hover:bg-white/10"
                                    >
                                      {t("edit")}
                                    </button>
                                    <button
                                      type="button"
                                      onPointerDown={(e) => e.stopPropagation()}
                                      onClick={() => void deleteTextMessage(m)}
                                      className="w-full rounded-lg px-3 py-2 text-left text-sm font-medium text-red-300 hover:bg-white/10"
                                    >
                                      {t("msg.delete")}
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onPointerDown={(e) => e.stopPropagation()}
                                  onClick={() => setMessageMenu(null)}
                                   className="w-full rounded-lg px-3 py-2 text-left text-sm text-white/70 hover:bg-white/10"
                                >
                                  {t("common.cancel")}
                                </button>
                              </SentMessagePopup>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}

                  <div ref={endRef} />
                </div>
              </div>

              {peerBlocked && (
                <div className="border-t border-slate-200 bg-slate-100 px-3 py-2 flex items-center gap-2 text-sm text-slate-700">
                  <span className="min-w-0 flex-1">{t("msg.block.banner")}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await unblockPeer();
                      if (ok) toast.success(t("msg.block.undone"));
                      else toast.error(t("msg.block.failed"));
                    }}
                    className="shrink-0 rounded-full bg-[#006B3F] px-3 py-1 text-xs font-semibold text-white"
                  >
                    {t("msg.block.unblock")}
                  </button>
                </div>
              )}

              <AdultConfirmDialog
                open={adultDialogOpen}
                userId={user.id}
                onClose={() => setAdultDialogOpen(false)}
              />

              <ReportMessageDialog
                messageId={reportMessageId}
                reporterId={user.id}
                onClose={() => setReportMessageId(null)}
              />

              {pending && (
                <div className="border-t border-[#19D66B]/15 bg-[#f7faf8] p-3 flex items-center gap-3 shadow-[0_-4px_14px_rgba(0,61,37,0.05)]">
                  <div className="shrink-0">
                    {pending.kind ===
                    "image" ? (
                      <img
                        src={pending.url}
                        alt="preview"
                        className="h-20 w-20 object-cover rounded-md"
                      />
                    ) : pending.kind ===
                      "video" ? (
                      <video
                        src={pending.url}
                        className="h-20 w-20 object-cover rounded-lg border border-slate-200"
                      />
                    ) : pending.kind ===
                      "audio" ? (
                      <audio
                        src={pending.url}
                        controls
                        className="h-10"
                      />
                    ) : (
                      <div className="h-20 w-20 rounded-lg bg-slate-100 flex items-center justify-center text-slate-500 text-xs px-2 text-center break-all">
                        {pending.file.name}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={cancelPending}
                    disabled={busy}
                    className="h-10 px-3 rounded-full text-sm font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                  >
                    {t("common.cancel")}
                  </button>

                  <button
                    type="button"
                    onClick={confirmSendPending}
                    disabled={busy}
                    className="h-10 px-4 rounded-full text-sm font-semibold bg-[#006B3F] hover:bg-[#007A48] active:bg-[#005A35] shadow-[0_0_14px_rgba(25,214,107,0.22)] text-white flex items-center gap-1.5 disabled:opacity-60"
                  >
                    {busy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                     {t("msg.send")}
                  </button>
                </div>
              )}

              {replyTo && (
                <div className="shrink-0 px-3 py-2 bg-[#edf0e4] border-t border-[#19D66B]/20">
                  <div className="flex items-center gap-2 rounded-xl bg-white border-l-4 border-[#19D66B] px-3 py-2 shadow-sm">
                    <div className="flex-1 min-w-0">
                      <p className="text-[11px] font-bold text-[#006B3F]">
                         {t("msg.replyingTo")}
                      </p>

                      <p className="text-xs text-slate-500 truncate">
                        {replyTo.content.startsWith(
                          "mm://",
                        )
                          ? t("msg.photo")
                          : replyTo.content}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setReplyTo(null)
                      }
                      className="h-7 w-7 shrink-0 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100"
                      aria-label={t("msg.cancelReply")}
                    >
                      ×
                    </button>
                  </div>
                </div>
              )}

              <div className="shrink-0 bg-[#edf0e4] px-2 py-1.5 md:px-2.5 md:py-2 flex items-end gap-2">
                <input
                  ref={galleryInputRef}
                  type="file"
                  accept="image/*,video/*"
                  className="hidden"
                  onChange={(e) => {
                    const f =
                      e.target.files?.[0];

                    if (f) queueFile(f);

                    e.target.value = "";
                  }}
                />

                <input
                  ref={documentInputRef}
                  type="file"
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.zip,.csv,application/*"
                  className="hidden"
                  onChange={(e) => {
                    const f =
                      e.target.files?.[0];

                    if (f) queueFile(f);

                    e.target.value = "";
                  }}
                />

                <input
                  ref={attachInputRef}
                  type="file"
                  className="hidden"
                  onChange={(e) => {
                    const f =
                      e.target.files?.[0];

                    if (f) queueFile(f);

                    e.target.value = "";
                  }}
                />

                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => {
                    const f =
                      e.target.files?.[0];

                    if (f) queueFile(f);

                    e.target.value = "";
                  }}
                />

                {recording ? (
                  <div className="flex-1 min-w-0 flex items-center gap-3 bg-white rounded-full pl-3 pr-2 py-1.5 shadow-[0_2px_8px_rgba(0,0,0,0.08)] min-h-[56px]">
                    <button
                      type="button"
                      onClick={cancelRecording}
                      className="h-10 w-10 shrink-0 rounded-full flex items-center justify-center text-red-500 hover:bg-red-50"
                      aria-label={t("msg.cancelRecording")}
                    >
                      <Trash2 className="h-7 w-7" />
                    </button>

                    <span className="h-2.5 w-2.5 rounded-full bg-red-500 animate-pulse" />

                    <span className="text-base font-medium text-slate-700 tabular-nums">
                      {fmtSecs(recordSecs)}
                    </span>

                    <span className="flex-1 text-sm text-slate-500 truncate">
                      {t("msg.recording")}
                    </span>
                  </div>
                ) : (
                 
                   <div className="flex-1 min-w-0 flex items-center gap-1 bg-white rounded-[28px] pl-2 pr-1.5 py-1 shadow-[0_4px_14px_rgba(0,61,37,0.09)] ring-1 ring-[#19D66B]/15 focus-within:ring-2 focus-within:ring-[#19D66B]/30 transition-all duration-200 min-h-[44px]">
                    <Popover>
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          className="h-9 w-9 shrink-0 self-end rounded-full flex items-center justify-center text-[#006B3F] hover:text-[#005A35] transition-all duration-200"                          aria-label={t("msg.emoji")}
                        >
                          <Smile className="h-6 w-6" />
                        </button>
                      </PopoverTrigger>

                      <PopoverContent
                        align="start"
                        side="top"
                        className="w-64 p-2 rounded-2xl border border-[#19D66B]/20 bg-white shadow-[0_8px_30px_rgba(0,61,37,0.14)]"
                      >
                        <div className="grid grid-cols-8 gap-1 text-xl">
                          {[
                            "😀",
                            "😁",
                            "😂",
                            "🤣",
                            "😊",
                            "😍",
                            "😘",
                            "😎",
                            "🤩",
                            "🥳",
                            "😇",
                            "🙂",
                            "😉",
                            "😋",
                            "😜",
                            "🤔",
                            "😴",
                            "😢",
                            "😭",
                            "😡",
                            "👍",
                            "👎",
                            "🙏",
                            "👏",
                            "🙌",
                            "💪",
                            "👌",
                            "✌️",
                            "🤝",
                            "❤️",
                            "🧡",
                            "💛",
                            "💚",
                            "💙",
                            "💜",
                            "🖤",
                            "🤍",
                            "💔",
                            "💯",
                            "🔥",
                            "✨",
                            "🎉",
                            "🎊",
                            "🎁",
                            "🌹",
                            "🌸",
                            "☀️",
                            "🌙",
                            "⭐",
                            "⚡",
                            "☕",
                            "🍕",
                            "🍔",
                            "🍰",
                            "🍎",
                            "🍓",
                            "🍩",
                            "🍻",
                          ].map((e) => (
                            <button
                              key={e}
                              type="button"
                              className="h-8 w-8 rounded-xl hover:bg-[#DFF7E8] active:bg-[#C8F0D8] flex items-center justify-center transition-colors"
                              onClick={() =>
                                setText(
                                  (t) => t + e,
                                )
                              }
                            >
                              {e}
                            </button>
                          ))}
                        </div>
                      </PopoverContent>
                    </Popover>       
                  <textarea
                    value={text} 
                    ref={(el) => { 
                      if (el && text === "") { 
                      el.style.height = "auto"; } }}
                    onChange={(e) => { 
                    setText(e.target.value); 
                    e.currentTarget.style.height = "auto"; 
                    e.currentTarget.style.height = `${Math.min( 
                    e.currentTarget.scrollHeight, 180, )}px`; }}
                 placeholder={t("msg.placeholder")}
                data-message-input
                disabled={busy}
                maxLength={2000}
                rows={1}
                className="flex-1 resize-none bg-transparent text-[17px] leading-4 py-0 px-1 max-h-[180px] focus:outline-none placeholder:text-slate-400 text-slate-800"
                   />
                  <Drawer 
                    open={attachOpen}
                      onOpenChange={setAttachOpen}
                    >
                      <DrawerTrigger asChild>
                        <button
                          type="button"
                          disabled={busy}
                          className="h-10 w-10 shrink-0 self-end rounded-full flex items-center justify-center text-[#006B3F] hover:bg-[#DFF7E8] active:bg-[#C8F0D8] disabled:opacity-50 transition-all duration-200 hover:scale-105 active:scale-95 hover:shadow-[0_3px_10px_rgba(25,214,107,0.18)]"
                          aria-label={t("msg.attach")}
                        >
                          <Paperclip className="h-6 w-6" />
                        </button>
                      </DrawerTrigger>

                      <DrawerContent className="rounded-t-3xl border-0 bg-[#f7faf8] shadow-[0_-8px_30px_rgba(0,61,37,0.12)]">
                        <DrawerTitle className="sr-only">
                          {t("msg.attach")}
                        </DrawerTitle>

                        <div className="px-6 pt-1 text-center">
                          <p className="text-sm font-bold text-[#003D25] tracking-tight">
                            {t("msg.attachTitle")}
                          </p>

                          <p className="mt-0.5 text-[11px] text-slate-500 tracking-wide">
                            {t("msg.attachHint")}
                          </p>
                        </div>

                        <div className="px-6 pt-5 pb-8 grid grid-cols-2 gap-6 max-w-xs mx-auto w-full">
                          {[
                            {
                              label: t("msg.gallery"),
                              icon: Images,
                              bg: "bg-[#DFF7E8]",
                              fg: "text-[#006B3F]",
                              onClick: () => {
                                setAttachOpen(false);
                                galleryInputRef.current?.click();
                              },
                            },
                            {
                              label: t("msg.camera"),
                              icon: Camera,
                              bg: "bg-[#DFF7E8]",
                              fg: "text-[#006B3F]",
                              onClick: () => {
                                setAttachOpen(false);
                                cameraInputRef.current?.click();
                              },
                            },
                          ].map(
                            ({
                              label,
                              icon: Icon,
                              bg,
                              fg,
                              onClick,
                            }) => (
                              <button
                                key={label}
                                type="button"
                                onClick={onClick}
                                className="flex flex-col items-center gap-1.5"
                              >
                                <span
                                  className={`h-14 w-14 rounded-2xl border border-[#19D66B]/20 shadow-[0_4px_12px_rgba(0,61,37,0.08)] flex items-center justify-center ${bg} transition-all duration-200 hover:scale-105 active:scale-95 hover:shadow-[0_6px_16px_rgba(25,214,107,0.18)]`}
                                >
                                  <Icon
                                    className={`h-7 w-7 ${fg}`}
                                    strokeWidth={2.2}
                                  />
                                </span>

                                <span className="text-[11px] font-semibold text-[#003D25] tracking-wide">
                                  {label}
                                </span>
                              </button>
                            ),
                          )}
                        </div>
                      </DrawerContent>
                    </Drawer>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (recording) {
                      return stopAndSendRecording();
                    }

                    if (text.trim()) {
                      return send();
                    }

                    return startRecording();
                  }}
                  disabled={busy}
                  className={`h-10 w-10 shrink-0 rounded-full flex items-center justify-center shadow-[0_4px_12px_rgba(0,0,0,0.15)] disabled:opacity-60 transition-all duration-200 hover:scale-105 active:scale-95 ${
                  recording
                  ? "bg-red-500 text-white hover:bg-red-600"
                 : text.trim()
                ? "bg-[#006B3F] text-white hover:bg-[#007A48] active:bg-[#005A35]"
               : "bg-[#8FDEAD] text-[#005A35] hover:bg-[#7DD99F] active:bg-[#6DCE91]"
                }`}
                  aria-label={
                    recording
                      ? t("msg.sendVoice")
                      : text.trim()
                        ? t("msg.send")
                        : t("msg.recordVoice")
                  }
                >
                  {busy ? (
                    <Loader2 className="h-6 w-6 animate-spin" />
                  ) : recording ||
                    text.trim() ? (
                    <Send className="h-6 w-6" />
                  ) : (
                    <Mic className="h-6 w-6 text-[#005A35]" />
                  )}
                </button>
              </div>
            </>
          ) : (
            <div className="hidden md:flex flex-1 items-center justify-center bg-[#edf0e4]">
              <div className="flex flex-col items-center text-center px-6">
                <div className="h-20 w-20 rounded-full bg-gradient-to-br from-[#DFF7E8] via-[#EAFBF0] to-white border border-[#19D66B]/30 shadow-[0_8px_30px_rgba(25,214,107,0.12)] flex items-center justify-center mb-4">
                  <MessageCircle
                    className="h-9 w-9 text-[#006B3F]"
                    strokeWidth={1.8}
                  />
                </div>

                <h3 className="text-lg font-bold text-[#003D25]">
                  {t("msg.yourMessages")}
                </h3>

                <p className="mt-1 text-sm text-slate-500 max-w-xs">
                  {t("msg.selectConversation")}
                </p>

                <div className="mt-4 flex items-center gap-2 text-[11px] font-medium text-[#006B3F]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#19D66B]" />
                  {t("msg.tagline")}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
      {receivedCopyMenu && receivedCopyMenu.message.sender_id === activePeer && (
        <ReceivedTextCopyPopup
          anchor={receivedCopyMenu.anchor}
          onClose={() => setReceivedCopyMenu(null)}
          onCopy={() => {
            void copyTextMessage(receivedCopyMenu.message);
            setReceivedCopyMenu(null);
          }}
        />
      )}
    </Layout>
  );
}

function Avatar({
  p,
  size,
}: {
  p: Profile | undefined;
  size?: string;
}) {
  const name =
    p?.display_name ??
    p?.username ??
    "U";

  return (
    <div
      className={`shrink-0 rounded-full bg-gradient-to-br from-[#19D66B] via-[#006B3F] to-[#003D25] flex items-center justify-center text-white font-bold overflow-hidden ${
        size ?? "h-10 w-10 text-sm"
      }`}
    >
      {p?.avatar_url ? (
        <img
          src={p.avatar_url}
          alt={name}
          className="h-full w-full object-cover"
          referrerPolicy="no-referrer"
          onError={(e) => {
            (
              e.currentTarget as HTMLImageElement
            ).style.display = "none";
          }}
        />
      ) : (
        name[0]?.toUpperCase()
      )}
    </div>
  );
}

function MessageAttachment({
  path,
  messageId,
  viewerId,
  onReport,
  onDeleted,
  onReply,
}: {
  path: string;
  messageId: string;
  viewerId: string;
  /** Present only on messages from the other person. */
  onReport?: () => void;
  onDeleted: () => void;
  onReply: () => void;
}) {
  const { t } = useI18n();

  const sensitive = useSensitiveFlag(path);
  const [revealed, setRevealed] = useState(false);

  const [url, setUrl] =
    useState<string | null>(null);

  const [err, setErr] =
    useState(false);

  const [open, setOpen] =
    useState(false);

  const [menuOpen, setMenuOpen] =
    useState(false);

  const pressTimer =
    useRef<number | null>(null);

  const longPressed =
    useRef(false);

  useEffect(() => {
    let alive = true;

    (async () => {
      const { data, error } =
        await supabase.storage
          .from("message-media")
          .createSignedUrl(path, 3600);

      if (!alive) return;

      if (
        error ||
        !data?.signedUrl
      ) {
        setErr(true);
      } else {
        setUrl(data.signedUrl);
      }
    })();

    return () => {
      alive = false;
    };
  }, [path]);

  const ext =
    path.split(".").pop()?.toLowerCase() ??
    "";

  const fname =
    path.split("/").pop()?.toLowerCase() ??
    "";

  const isVoice =
    fname.startsWith("voice-");

  const isImage = [
    "png",
    "jpg",
    "jpeg",
    "gif",
    "webp",
    "avif",
  ].includes(ext);

  const isAudio =
    isVoice ||
    [
      "mp3",
      "wav",
      "m4a",
      "ogg",
      "oga",
      "weba",
    ].includes(ext);

  const isVideo =
    !isAudio &&
    [
      "mp4",
      "webm",
      "mov",
      "m4v",
    ].includes(ext);

  const blobToBase64 = (blob: Blob) =>
    new Promise<string>(
      (resolve, reject) => {
        const reader = new FileReader();

        reader.onloadend = () => {
          const result =
            reader.result as string;

          const comma =
            result.indexOf(",");

          resolve(
            comma >= 0
              ? result.slice(comma + 1)
              : result,
          );
        };

        reader.onerror = () =>
          reject(reader.error);

        reader.readAsDataURL(blob);
      },
    );

  const copyImage = async () => {
    if (!url) {
      toast.error(
        t("msg.imageNotReady"),
      );
      return;
    }

    try {
      const res = await fetch(url, {
        cache: "no-store",
      });

      if (!res.ok) {
        throw new Error(
          "fetch failed",
        );
      }

      const blob = await res.blob();

      if (
        navigator.clipboard?.write &&
        "ClipboardItem" in window
      ) {
        const type =
          blob.type || "image/png";

        const imageBlob =
          blob.type === type
            ? blob
            : blob.slice(
                0,
                blob.size,
                type,
              );

        await navigator.clipboard.write([
          new ClipboardItem({
            [type]: imageBlob,
          }),
        ]);

        toast.success(
          t("msg.imageCopied"),
        );

        return;
      }

      await navigator.clipboard.writeText(
        url,
      );

      toast.success(
        t("msg.linkCopied"),
      );
    } catch {
      toast.error(
        t("msg.copyFailed"),
      );
    }
  };

  const downloadFile = async () => {
    if (!url) {
      toast.error(t("msg.imageNotReady"));
      return;
    }

    const filename = (
      fname || `image-${Date.now()}.${ext || "jpg"}`
    ).replace(/[^a-z0-9._-]/gi, "-");

    try {
      const { data, error } = await supabase.storage
        .from("message-media")
        .createSignedUrl(path, 120, {
          download: filename,
        });

      if (error || !data?.signedUrl) {
        throw new Error("Download URL unavailable");
      }

      if (Capacitor.isNativePlatform()) {
        const { Filesystem, Directory } =
          await import("@capacitor/filesystem");

        const response = await fetch(data.signedUrl);
        if (!response.ok) throw new Error("Download failed");

        const blob = await response.blob();
        const base64 = await blobToBase64(blob);

        await Filesystem.writeFile({
          path: filename,
          data: base64,
          directory: Directory.Documents,
          recursive: true,
        });

        toast.success(t("msg.downloadStarted"));
        return;
      }

      const a = document.createElement("a");
      a.href = data.signedUrl;
      a.download = filename;
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();

      toast.success(t("msg.downloadStarted"));
    } catch {
      toast.error(t("msg.downloadFailed"));
    }
  };

  const deleteMessage = async () => {
    if (
      !confirm(
        t("msg.deleteAttachmentConfirm"),
      )
    ) {
      return;
    }

    const { error } =
      await supabase
        .from("messages")
        .delete()
        .eq("id", messageId);

    if (error) {
      toast.error(
        t("msg.deleteFailedShort"),
      );
    } else {
      onDeleted();

      toast.success(
        t("msg.deletedShort"),
      );
    }
  };

  const startPress = () => {
    longPressed.current = false;

    if (pressTimer.current) {
      window.clearTimeout(
        pressTimer.current,
      );
    }

    pressTimer.current =
      window.setTimeout(() => {
        longPressed.current = true;

        try {
          if ("vibrate" in navigator) {
            navigator.vibrate(15);
          }
        } catch {}

        setMenuOpen(true);
      }, 450);
  };

  const clearPress = () => {
    if (pressTimer.current) {
      window.clearTimeout(
        pressTimer.current,
      );

      pressTimer.current = null;
    }
  };

  if (err) {
    return (
      <span className="italic opacity-70">
        {t("msg.attachmentUnavailable")}
      </span>
    );
  }

  if (!url) {
    return (
      <span className="italic opacity-70">
        {t("msg.loadingAttachment")}
      </span>
    );
  }

  if ((isImage || isVideo) && sensitive === undefined) {
    return (
      <span className="italic opacity-70">
        {t("msg.loadingAttachment")}
      </span>
    );
  }

  if ((isImage || isVideo) && sensitive && !revealed) {
    return (
      <SensitiveMediaCover
        userId={viewerId}
        onReveal={() => setRevealed(true)}
      />
    );
  }

  if (isImage) {
    return (
      <>
        <div className="relative w-fit max-w-full">
          <button
            type="button"
            className="media-actions block max-w-full rounded-lg cursor-zoom-in select-none overflow-hidden touch-manipulation"
            onClick={() => {
              if (longPressed.current) {
                longPressed.current = false;
                return;
              }

              setOpen(true);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenuOpen(true);
            }}
            onTouchStart={startPress}
            onTouchEnd={clearPress}
            onTouchMove={clearPress}
            onTouchCancel={clearPress}
            aria-label={t("msg.openImage")}
          >
            <img
              src={url}
              alt="attachment"
              loading="lazy"
              draggable={false}
              className="block max-w-full max-h-64 rounded-md select-none"
            />
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen(true);
            }}
            className="absolute top-2 right-2 h-8 w-8 rounded-full bg-black/45 hover:bg-black/60 text-white flex items-center justify-center shadow-sm"
            aria-label={t("msg.options")}
          >
            <MoreVertical className="h-4 w-4" />
          </button>

          {open && (
            <div
              role="dialog"
              aria-modal="true"
              onClick={() => setOpen(false)}
              className="fixed inset-0 z-[300] bg-black/90 flex items-center justify-center p-4"
            >
              <div className="media-actions max-w-full max-h-full touch-manipulation">
                <img
                  src={url}
                  alt="attachment full size"
                  draggable={false}
                  className="max-w-full max-h-full object-contain select-none"
                  onClick={(e) => e.stopPropagation()}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setMenuOpen(true);
                  }}
                  onTouchStart={(e) => {
                    e.stopPropagation();
                    startPress();
                  }}
                  onTouchEnd={(e) => {
                    e.stopPropagation();
                    clearPress();
                  }}
                  onTouchMove={(e) => {
                    e.stopPropagation();
                    clearPress();
                  }}
                  onTouchCancel={(e) => {
                    e.stopPropagation();
                    clearPress();
                  }}
                />
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(false);
                }}
                className="absolute top-4 right-4 text-white text-2xl leading-none w-10 h-10 rounded-full bg-black/50 hover:bg-black/70 flex items-center justify-center"
                aria-label={t("capture.close")}
              >
                ×
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void downloadFile();
                }}
                className="absolute bottom-4 right-4 text-white text-sm px-4 py-2 rounded-full bg-black/50 hover:bg-black/70"
              >
                {t("msg.download")}
              </button>
            </div>
          )}

          {menuOpen && (
            <div
              className="fixed inset-0 z-[400] bg-black/60 flex items-end sm:items-center justify-center"
              onClick={() => setMenuOpen(false)}
            >
              <div
                className="w-full sm:w-80 bg-white rounded-t-2xl sm:rounded-2xl overflow-hidden shadow-xl"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    void copyImage();
                  }}
                  className="w-full px-5 py-4 text-left text-sm font-semibold border-b border-slate-100 active:bg-slate-100 text-slate-800"
                >
                  {t("msg.copy")}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onReply();
                  }}
                  className="w-full px-5 py-4 text-left text-sm font-semibold border-b border-slate-100 active:bg-slate-100 text-slate-800"
                >
                  {t("msg.reply")}
                </button>

                {onReport && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onReport();
                    }}
                    className="w-full px-5 py-4 text-left text-sm font-semibold border-b border-slate-100 active:bg-slate-100 text-red-600"
                  >
                    {t("msg.report.action")}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    void downloadFile();
                  }}
                  className="w-full px-5 py-4 text-left text-sm font-semibold border-b border-slate-100 active:bg-slate-100 text-slate-800"
                >
                  {t("msg.download")}
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    setMenuOpen(false);

                    if (!url) {
                      toast.error(t("msg.imageNotReady"));
                      return;
                    }

                    try {
                      if (Capacitor.isNativePlatform()) {
                        const { Share } = await import("@capacitor/share");

                        await Share.share({
                          title: fname,
                          url,
                          dialogTitle: t("msg.share"),
                        });
                      } else if (navigator.share) {
                        await navigator.share({
                          title: fname,
                          url,
                        });
                      } else {
                        await navigator.clipboard.writeText(url);
                        toast.success(t("msg.linkCopied"));
                      }
                    } catch (error) {
                      if (
                        error instanceof Error &&
                        error.name !== "AbortError"
                      ) {
                        toast.error(t("msg.copyFailed"));
                      }
                    }
                  }}
                  className="w-full px-5 py-4 text-left text-sm font-semibold border-b border-slate-100 active:bg-slate-100 text-slate-800"
                >
                  {t("msg.share")}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    void deleteMessage();
                  }}
                  className="w-full px-5 py-4 text-left text-sm font-semibold border-b border-slate-100 active:bg-slate-100 text-rose-600"
                >
                  {t("msg.delete")}
                </button>

                <button
                  type="button"
                  onClick={() => setMenuOpen(false)}
                  className="w-full py-3 text-sm font-semibold text-slate-600 active:bg-slate-50"
                >
                  {t("common.cancel")}
                </button>
              </div>
            </div>
          )}
        </div>
      </>
    );
  }

  if (isVideo) {
    return (
      <div className="relative w-fit max-w-full">
        <video
          src={url}
          controls
          className="max-w-full max-h-64 rounded-lg"
        />
        {onReport && (
          <button
            type="button"
            onClick={onReport}
            className="absolute top-2 right-2 h-8 w-8 rounded-full bg-black/45 hover:bg-black/60 text-white flex items-center justify-center shadow-sm"
            aria-label={t("msg.report.action")}
          >
            <Flag className="h-4 w-4" />
          </button>
        )}
      </div>
    );
  }

  if (isAudio) {
    return (
      <audio
        src={url}
        controls
        className="max-w-full"
      />
    );
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="underline"
    >
      {t("msg.openAttachment")}
    </a>
  );
}
