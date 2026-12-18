import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { EyeOff, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/lib/i18n";
import { isAdultDateOfBirth } from "@/lib/chat-media-policy";

/** Full-screen dialog rendered at the page root (message bubbles are transformed and would trap it). */
function Overlay({
  labelledBy,
  onClose,
  children,
}: {
  labelledBy: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
      className="fixed inset-0 z-[500] flex items-end justify-center bg-black/60 sm:items-center"
      onClick={onClose}
    >
      {children}
    </div>,
    document.body,
  );
}

/* ---------- 18+ confirmation (self-declared) ---------- */

const adultStore = {
  userId: null as string | null,
  isAdult: null as boolean | null,
  listeners: new Set<() => void>(),
};

function setAdult(userId: string, isAdult: boolean | null) {
  adultStore.userId = userId;
  adultStore.isAdult = isAdult;
  adultStore.listeners.forEach((listener) => listener());
}

function subscribeAdult(listener: () => void) {
  adultStore.listeners.add(listener);
  return () => {
    adultStore.listeners.delete(listener);
  };
}

/** `null` while loading, then whether this user has confirmed they are 18+. */
export function useAdultStatus(userId: string | undefined): boolean | null {
  const value = useSyncExternalStore(
    subscribeAdult,
    () => (userId && adultStore.userId === userId ? adultStore.isAdult : null),
    () => null,
  );

  useEffect(() => {
    if (!userId || adultStore.userId === userId) return;
    adultStore.userId = userId;
    adultStore.isAdult = null;
    void supabase
      .from("adult_confirmations")
      .select("user_id")
      .eq("user_id", userId)
      .maybeSingle()
      .then(({ data }) => setAdult(userId, !!data));
  }, [userId]);

  return value;
}

export function AdultConfirmDialog({
  open,
  userId,
  onClose,
  onConfirmed,
}: {
  open: boolean;
  userId: string;
  onClose: () => void;
  onConfirmed?: () => void;
}) {
  const { t } = useI18n();
  const [dob, setDob] = useState("");
  const [agree, setAgree] = useState(false);
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const submit = async () => {
    if (!isAdultDateOfBirth(dob)) {
      toast.error(t("msg.adult.underage"));
      return;
    }
    setSaving(true);
    const { error } = await supabase
      .from("adult_confirmations")
      .insert({ user_id: userId, date_of_birth: dob });
    setSaving(false);
    // 23505: already confirmed earlier.
    if (error && error.code !== "23505") {
      toast.error(t(error.code === "42501" ? "msg.adult.underage" : "msg.adult.failed"));
      return;
    }
    setAdult(userId, true);
    toast.success(t("msg.adult.saved"));
    onConfirmed?.();
    onClose();
  };

  return (
    <Overlay labelledBy="adult-confirm-title" onClose={onClose}>
      <div
        className="w-full rounded-t-2xl bg-white p-5 shadow-xl sm:w-96 sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="adult-confirm-title" className="text-lg font-bold text-slate-900">
          {t("msg.adult.title")}
        </h2>
        <p className="mt-1 text-sm text-slate-600">{t("msg.adult.body")}</p>

        <label htmlFor="adult-dob" className="mt-4 block text-sm font-semibold text-slate-800">
          {t("msg.adult.dob")}
        </label>
        <input
          id="adult-dob"
          type="date"
          value={dob}
          max={new Date().toISOString().slice(0, 10)}
          onChange={(e) => setDob(e.target.value)}
          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-base text-slate-900"
        />

        <label className="mt-4 flex items-start gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={agree}
            onChange={(e) => setAgree(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0"
          />
          <span>{t("msg.adult.agree")}</span>
        </label>

        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700"
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            disabled={!dob || !agree || saving}
            onClick={() => void submit()}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#006B3F] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {t("msg.adult.confirm")}
          </button>
        </div>
      </div>
    </Overlay>
  );
}

/* ---------- Sensitive media: blurred until tapped and confirmed ---------- */

const sensitiveCache = new Map<string, boolean>();

/** `undefined` while loading. Files with no check record (older ones) are not sensitive. */
export function useSensitiveFlag(path: string): boolean | undefined {
  const [value, setValue] = useState<boolean | undefined>(() => sensitiveCache.get(path));

  useEffect(() => {
    const cached = sensitiveCache.get(path);
    if (cached !== undefined) {
      setValue(cached);
      return;
    }
    let alive = true;
    void supabase
      .from("message_media_checks")
      .select("sensitive")
      .eq("path", path)
      .maybeSingle()
      .then(({ data, error }) => {
        // If the check record cannot be read, keep the cover on rather than
        // risk showing sensitive media uncovered. Not cached, so it is retried.
        const sensitive = error ? true : !!data?.sensitive;
        if (!error) sensitiveCache.set(path, sensitive);
        if (alive) setValue(sensitive);
      });
    return () => {
      alive = false;
    };
  }, [path]);

  return value;
}

export function SensitiveMediaCover({
  userId,
  onReveal,
}: {
  userId: string;
  onReveal: () => void;
}) {
  const { t } = useI18n();
  const isAdult = useAdultStatus(userId);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [adultOpen, setAdultOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (isAdult === null) return;
          if (isAdult) setConfirmOpen(true);
          else setAdultOpen(true);
        }}
        className="flex h-40 w-56 max-w-full flex-col items-center justify-center gap-1.5 rounded-lg bg-slate-800 px-3 text-center text-white"
      >
        <EyeOff className="h-6 w-6" aria-hidden="true" />
        <span className="text-sm font-semibold">{t("msg.sensitive.title")}</span>
        <span className="text-xs text-white/75">{t("msg.sensitive.tap")}</span>
      </button>

      {confirmOpen && (
        <Overlay labelledBy="sensitive-confirm-title" onClose={() => setConfirmOpen(false)}>
          <div
            className="w-full rounded-t-2xl bg-white p-5 shadow-xl sm:w-80 sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="sensitive-confirm-title" className="text-lg font-bold text-slate-900">
              {t("msg.sensitive.confirmTitle")}
            </h2>
            <p className="mt-1 text-sm text-slate-600">{t("msg.sensitive.confirmBody")}</p>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="flex-1 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700"
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmOpen(false);
                  onReveal();
                }}
                className="flex-1 rounded-xl bg-[#006B3F] px-4 py-2.5 text-sm font-semibold text-white"
              >
                {t("msg.sensitive.view")}
              </button>
            </div>
          </div>
        </Overlay>
      )}

      <AdultConfirmDialog
        open={adultOpen}
        userId={userId}
        onClose={() => setAdultOpen(false)}
        onConfirmed={() => setConfirmOpen(true)}
      />
    </>
  );
}

/* ---------- Report and Block ---------- */

// Stored in English so the admin review list reads the same in every language.
export const REPORT_REASONS = [
  { key: "msg.report.reason.sexual", stored: "Unwanted nudity or sexual content" },
  { key: "msg.report.reason.minor", stored: "Involves someone under 18" },
  { key: "msg.report.reason.nonConsent", stored: "Shared without consent" },
  { key: "msg.report.reason.harassment", stored: "Harassment or threats" },
  { key: "msg.report.reason.scam", stored: "Scam or spam" },
  { key: "msg.report.reason.other", stored: "Something else" },
] as const;

export function ReportMessageDialog({
  messageId,
  reporterId,
  onClose,
}: {
  messageId: string | null;
  reporterId: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [sending, setSending] = useState(false);

  if (!messageId) return null;

  const send = async (reason: string) => {
    setSending(true);
    const { error } = await supabase
      .from("message_reports")
      .insert({ message_id: messageId, reporter_id: reporterId, reason });
    setSending(false);
    if (error) {
      toast.error(t("msg.report.failed"));
      return;
    }
    toast.success(t("msg.report.sent"));
    onClose();
  };

  return (
    <Overlay labelledBy="report-message-title" onClose={onClose}>
      <div
        className="w-full overflow-hidden rounded-t-2xl bg-white shadow-xl sm:w-96 sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 pb-2 pt-5">
          <h2 id="report-message-title" className="text-lg font-bold text-slate-900">
            {t("msg.report.title")}
          </h2>
          <p className="mt-1 text-sm text-slate-600">{t("msg.report.hint")}</p>
        </div>
        {REPORT_REASONS.map((reason) => (
          <button
            key={reason.key}
            type="button"
            disabled={sending}
            onClick={() => void send(reason.stored)}
            className="w-full border-t border-slate-100 px-5 py-3.5 text-left text-sm font-semibold text-slate-800 active:bg-slate-100 disabled:opacity-50"
          >
            {t(reason.key)}
          </button>
        ))}
        <button
          type="button"
          onClick={onClose}
          className="w-full border-t border-slate-100 px-5 py-3.5 text-left text-sm text-slate-500 active:bg-slate-100"
        >
          {t("common.cancel")}
        </button>
      </div>
    </Overlay>
  );
}

/** Whether the signed-in user has blocked `peerId`, with block and unblock actions. */
export function useBlockState(userId: string | undefined, peerId: string | null) {
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    setBlocked(false);
    if (!userId || !peerId) return;
    let alive = true;
    void supabase
      .from("user_blocks")
      .select("id")
      .eq("blocker_id", userId)
      .eq("blocked_id", peerId)
      .maybeSingle()
      .then(({ data }) => {
        if (alive) setBlocked(!!data);
      });
    return () => {
      alive = false;
    };
  }, [userId, peerId]);

  const block = async () => {
    if (!userId || !peerId) return false;
    const { error } = await supabase
      .from("user_blocks")
      .insert({ blocker_id: userId, blocked_id: peerId });
    if (error && error.code !== "23505") return false;
    setBlocked(true);
    return true;
  };

  const unblock = async () => {
    if (!userId || !peerId) return false;
    const { error } = await supabase
      .from("user_blocks")
      .delete()
      .eq("blocker_id", userId)
      .eq("blocked_id", peerId);
    if (error) return false;
    setBlocked(false);
    return true;
  };

  return { blocked, block, unblock };
}
