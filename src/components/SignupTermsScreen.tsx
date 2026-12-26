import { useEffect, useRef } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Loader2 } from "lucide-react";
import { getPublicLegal } from "@/lib/admin.functions";
import { isAndroidNativeShell } from "@/lib/native-plugins";
import { PUBLISHED_ORIGIN } from "@/lib/oauth-origin";
import { Checkbox } from "@/components/ui/checkbox";
import { useI18n } from "@/lib/i18n";

type Props = {
  accepted: boolean;
  busy: boolean;
  onAcceptedChange: (accepted: boolean) => void;
  onBack: () => void;
  onCreate: () => void;
};

export function SignupTermsScreen({ accepted, busy, onAcceptedChange, onBack, onCreate }: Props) {
  const { t } = useI18n();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const fn = useServerFn(getPublicLegal);
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["public-legal"],
    queryFn: async () => {
      // Match the existing Terms page: native Android uses the public API.
      if (!isAndroidNativeShell()) return fn();
      const response = await fetch(`${PUBLISHED_ORIGIN}/api/public/legal`);
      if (!response.ok) throw new Error("Legal content could not be loaded.");
      return await response.json() as Awaited<ReturnType<typeof getPublicLegal>>;
    },
  });
  const termsReady = !isPending && !isError && Boolean(data?.terms?.trim());

  useEffect(() => {
    headingRef.current?.focus();
    headingRef.current?.scrollIntoView({ block: "start" });
  }, []);

  return (
    <main className="min-h-screen bg-background px-4 py-6 sm:py-10">
      <div className="mx-auto max-w-2xl rounded-3xl border border-border bg-card p-6 text-card-foreground shadow-xl sm:p-8">
        <button type="button" onClick={onBack} disabled={busy} className="mb-6 inline-flex items-center gap-2 text-sm font-medium text-primary disabled:opacity-50">
          <ArrowLeft className="h-4 w-4" /> Back to Sign Up
        </button>
        <p className="mb-2 text-sm font-bold tracking-wide text-primary">VIP Life</p>
        <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-extrabold outline-hidden sm:text-3xl">{t("auth.terms")}</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">Please review the complete Terms &amp; Conditions before creating your account.</p>
        {isPending ? (
          <p role="status" className="mt-8 text-sm text-muted-foreground">{t("common.loading")}</p>
        ) : !termsReady ? (
          <div role="alert" className="mt-8 rounded-xl border border-border p-4">
            <p className="text-sm">Terms &amp; Conditions could not be loaded. Please try again before creating your account.</p>
            <button type="button" onClick={() => void refetch()} className="mt-3 text-sm font-semibold text-primary">Try again</button>
          </div>
        ) : (
          <article data-testid="signup-terms-text" className="mt-8 whitespace-pre-wrap break-words text-sm leading-relaxed sm:text-base">{data?.terms}</article>
        )}
        <div className="mt-8 border-t border-border pt-6">
          <label className="flex cursor-pointer items-start gap-3 text-sm leading-relaxed">
            <Checkbox checked={accepted} disabled={!termsReady || busy} onCheckedChange={(checked) => onAcceptedChange(checked === true)} className="mt-0.5 h-5 w-5" />
            <span>I have read and agree to the complete Terms &amp; Conditions.</span>
          </label>
          <button type="button" onClick={() => { if (termsReady && accepted && !busy) onCreate(); }} disabled={!termsReady || !accepted || busy} className="mt-5 flex w-full items-center justify-center gap-2 rounded-full bg-primary py-3 font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {t("auth.create")}
          </button>
          <p className="mt-5 text-center text-sm text-muted-foreground">
            <Link to="/privacy" target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline">{t("account.privacy")}</Link>
          </p>
        </div>
      </div>
    </main>
  );
}