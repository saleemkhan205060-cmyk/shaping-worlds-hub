import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { mountGoogleSignInButton } from "@/lib/google-account-chooser";
import { supabase } from "@/integrations/supabase/client";
import {
  publishAuthenticatedSession,
  useAuth,
} from "@/hooks/use-auth";
import {
  describeGoogleAuthError,
  isInstalledNativeRuntime,
  selectEmailWithNativeGoogle,
  signInWithNativeGoogle,
} from "@/lib/google-auth";
import { toast } from "sonner";
import { ChevronDown, Globe, Loader2 } from "lucide-react";
import { getOAuthRedirectOrigin } from "@/lib/oauth-origin";
import { useI18n } from "@/lib/i18n";
import { SignupTermsScreen } from "@/components/SignupTermsScreen";
import { SearchablePicker } from "@/components/SearchablePicker";
import { COUNTRIES } from "@/lib/picker-options";
import { isDuplicateSignup } from "@/lib/signup-duplicate";

export const Route = createFileRoute("/auth")({
  head: () => ({ meta: [
    { title: "Sign in or create an account | VIP Life" },
    { name: "description", content: "Sign in to VIP Life or create your account." },
    { property: "og:title", content: "Sign in or create an account | VIP Life" },
    { property: "og:description", content: "Sign in to VIP Life or create your account." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: AuthPage,
});
function AuthPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [age, setAge] = useState("");
  const [gender, setGender] = useState("");
  const [country, setCountry] = useState("");
  const [busy, setBusy] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [signupAccepted, setSignupAccepted] = useState(false);
  const leavingAuthRef = useRef(false);
  const googleButtonRef = useRef<HTMLDivElement>(null);
  const [googleButtonReady, setGoogleButtonReady] = useState(false);

  const leaveAuth = useCallback(() => {
    if (leavingAuthRef.current) return;
    leavingAuthRef.current = true;
    void navigate({ to: "/", replace: true });
  }, [navigate]);

  const authErrorMessage = (error: unknown, action: "signin" | "signup" | "google") => {
    const authError = error as { code?: string; message?: string; status?: number };
    const message = String(authError?.message ?? "");
    const code = String(authError?.code ?? "");

    if (code === "weak_password" || /weak|easy to guess|pwned/i.test(message)) {
      return t("auth.shortPassword");
    }
    if (code === "email_not_confirmed" || /email not confirmed/i.test(message)) {
      return t("auth.confirmEmail");
    }
    if (code === "user_already_exists" || /already registered|already exists/i.test(message)) {
      return t("auth.existingAccount");
    }
    if (authError?.status === 429 || /rate limit|too many requests/i.test(message)) {
      return t("auth.tooMany");
    }
    if (/timed out/i.test(message)) {
      return t("auth.timeout");
    }
    if (action === "signin") return t("auth.invalidCredentials");
    if (action === "google") {
      const detail = describeGoogleAuthError(error);
      return detail ? t("auth.googleDetail", { detail }) : t("auth.googleFailed");
    }
    return t("auth.createFailed");
  };

  useEffect(() => {
    if (!authLoading && user) leaveAuth();
  }, [user, authLoading, leaveAuth]);

  useEffect(() => {
    if (isInstalledNativeRuntime() || termsOpen) return;
    const container = googleButtonRef.current;
    if (!container) return;

    let active = true;
    setGoogleButtonReady(false);
    void mountGoogleSignInButton(container, {
      isActive: () => active,
      ...(mode === "signup" ? { onEmailSelected: (selectedEmail: string) => {
        if (active) setEmail(selectedEmail);
      } } : {}),
      width: Math.max(240, Math.floor(container.getBoundingClientRect().width)),
      onSignedIn: () => {
        if (!active) return;
        toast.success(t("auth.welcomeToast"));
        leaveAuth();
      },
      onError: (error) => {
        if (!active) return;
        console.error("Google popup sign-in error:", error);
        toast.error(authErrorMessage(error, "google"));
      },
    }).then((ready) => {
      if (active) setGoogleButtonReady(ready);
    });

    return () => {
      active = false;
      container.replaceChildren();
    };
  }, [leaveAuth, mode, termsOpen]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === "signup") {
      if (!country) {
        toast.error(t("accountEdit.selectCountry"));
        return;
      }
      setSignupAccepted(false);
      setTermsOpen(true);
      return;
    }
    await submitAccount();
  };

  const submitAccount = async () => {
    if (busy) return;
    if (mode === "signup" && !signupAccepted) {
      toast.error(t("auth.acceptTerms"));
      return;
    }
    setBusy(true);
    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
            email,
            password,
            options: {
              emailRedirectTo: `${getOAuthRedirectOrigin()}/`,
              data: {
                display_name: displayName || email.split("@")[0],
                age: Number(age),
                gender,
                country: country.trim(),
              },
            },
          });
        if (isDuplicateSignup(data, error)) {
          // One account per email: the account service created nothing.
          toast.error(t("auth.existingAccount"));
          setTermsOpen(false);
          setSignupAccepted(false);
          return;
        }
        if (error) throw error;
        if (data.session) {
          // signUp has already created and returned a server-issued session.
          // The shared auth listener persists it; a second getUser request here
          // can time out in Android WebView and incorrectly report failure.
          publishAuthenticatedSession(data.session);
          toast.success(t("auth.created"));
          leaveAuth();
        } else {
          toast.success(t("auth.confirmCreated"));
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        if (!data.session) {
          throw new Error("Sign-in completed without a valid session");
        }
        // The successful password response is the session source of truth and
        // onAuthStateChange publishes it to the rest of the app.
        publishAuthenticatedSession(data.session);
        toast.success(t("auth.welcomeToast"));
        leaveAuth();
      }
    } catch (err: unknown) {
      console.error("Auth error:", err);
      toast.error(authErrorMessage(err, mode));
    } finally {
      setBusy(false);
    }
  };

  const onForgotPassword = () => {
    const target = email.trim();
    void navigate({
      to: "/reset-password",
      search: { email: target || undefined },
    });
  };

  const onGoogle = async () => {
    setBusy(true);
    try {
      // The installed Android app must use Credential Manager. Running the web
      // GSI library inside its WebView opens a second Google page instead of
      // showing the device account list over this screen.
      if (isInstalledNativeRuntime()) {
        if (mode === "signup") {
          setEmail(await selectEmailWithNativeGoogle());
          return;
        }
        const nativeResult = await signInWithNativeGoogle();
        if (nativeResult.error) throw nativeResult.error;
        toast.success(t("auth.welcomeToast"));
        leaveAuth();
        return;
      }

      // On the web the visible Google control receives the user's click
      // directly. Programmatically clicking a hidden Google button is blocked
      // by browser popup protection and was why no account list appeared.
      if (!googleButtonReady) {
        toast.error(t("auth.googleLoading"));
      }
    } catch (error) {
      console.error("Google sign-in error:", describeGoogleAuthError(error), error);
      toast.error(authErrorMessage(error, "google"));
    } finally {
      setBusy(false);
    }
  };


  return (
    <>
    {termsOpen && mode === "signup" && (
      <SignupTermsScreen
        accepted={signupAccepted}
        busy={busy}
        onAcceptedChange={setSignupAccepted}
        onBack={() => { setTermsOpen(false); setSignupAccepted(false); }}
        onCreate={() => void submitAccount()}
      />
    )}
    <div hidden={termsOpen} className={`${termsOpen ? "hidden" : "flex"} min-h-screen bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 items-center justify-center p-4`}>
      <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl p-8">
        <Link to="/" className="flex items-center gap-2 justify-center mb-6">
       <div className="h-10 w-10 rounded-xl overflow-hidden">
        <img
        src="/logo.png"
        alt="VIP Life"
        className="h-full w-full object-contain"
        />
        </div>

        <div className="leading-tight">
         <div className="font-black text-2xl text-[#0b6b35] tracking-tight">
         VIP Life
         </div>
         </div>
         </Link>

        <h1 className="text-2xl font-extrabold text-center">
          {mode === "signin" ? t("auth.welcome") : t("auth.createTitle")}
        </h1>
        <p className="text-sm text-slate-500 text-center mt-1">
          {mode === "signin" ? t("auth.signInHelp") : t("auth.signupHelp")}
        </p>

        <div className={mode === "signup" ? "mt-3" : "mt-6"}>
         <div className="flex items-center">
  <div className="relative flex-1">
    <button
      type="button"
      onClick={() => void onGoogle()}
      disabled={busy}
      className="w-full flex items-center justify-center gap-2 py-2.5 pl-2 pr-12 text-sm font-semibold whitespace-nowrap border border-slate-200 rounded-full hover:bg-slate-50 disabled:opacity-50"
    >
      <GoogleIcon /> {t("auth.google")}
    </button>

    {!isInstalledNativeRuntime() && (
      <div
        ref={googleButtonRef}
        aria-hidden="true"
        className={`absolute inset-0 z-30 overflow-hidden rounded-full opacity-[0.01] ${
          busy ? "pointer-events-none" : ""
        }`}
      />
    )}

    <button
      type="button"
      aria-label={t("auth.chooseGoogle")}
      onClick={() => void onGoogle()}
      disabled={busy}
      className="absolute right-1 top-1/2 z-20 -translate-y-1/2 h-8 w-8 rounded-full flex items-center justify-center hover:bg-slate-50 disabled:opacity-50"
    >
      {busy ? (
        <Loader2 className="h-4 w-4 animate-spin text-slate-500" />
      ) : (
        <ChevronDown className="h-5 w-5 text-slate-600" />
      )}
    </button>
  </div>
</div>
        </div>


        <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
          <div className="flex-1 h-px bg-slate-200" /> {t("auth.or")}{" "}
          <div className="flex-1 h-px bg-slate-200" />
        </div>

        <form onSubmit={onSubmit} className="space-y-3">
          {mode === "signup" && (
            <>
              <input
                required
                maxLength={100}
                autoComplete="name"
                aria-label="Full Name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Full Name"
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-indigo-500"
              />
              <div className="relative">
                <select
                  required
                  aria-label={t("accountEdit.age")}
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  className="w-full appearance-none rounded-xl border border-slate-200 bg-white px-4 py-2.5 pr-10 text-sm focus:outline-none focus:border-indigo-500"
                >
                  <option value="">{t("accountEdit.age")}</option>
                  {Array.from({ length: 83 }, (_, index) => index + 18).map((option) => (
                    <option key={option} value={option}>{option}</option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              </div>
              <select
                required
                aria-label={t("accountEdit.gender")}
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:border-indigo-500"
              >
                <option value="">{t("accountEdit.selectGender")}</option>
                <option value="Male">{t("accountEdit.gender.male")}</option>
                <option value="Female">{t("accountEdit.gender.female")}</option>
              </select>
              <SearchablePicker
                value={country}
                onChange={setCountry}
                options={COUNTRIES}
                placeholder={t("accountEdit.selectCountry")}
                title={t("accountEdit.country")}
                allowCustom={false}
                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm flex items-center justify-between text-left focus:outline-none focus:border-indigo-500"
              />
            </>
          )}
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t("common.email")}
            className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-indigo-500"
          />
          <input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t("auth.password")}
            className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-indigo-500"
          />
          {mode === "signin" && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => void onForgotPassword()}
                disabled={busy}
                className="text-sm font-semibold text-[#117d43] hover:underline disabled:opacity-50"
              >
                {t("auth.forgot")}
              </button>
            </div>
          )}
          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 rounded-full bg-[#117d43] text-white font-semibold disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === "signin" ? t("common.signIn") : "Next"}
          </button>
        </form>

        <p className="mt-5 text-center text-sm text-slate-500">
          {mode === "signin" ? t("auth.newHere") + " " : t("auth.already") + " "}
          <button
            type="button"
            onClick={() => setMode(mode === "signin" ? "signup" : "signin")}
            className="text-[#117d43] font-semibold hover:underline"
          >
            {mode === "signin" ? t("auth.createLink") : t("common.signIn")}
          </button>
        </p>
      </div>
    </div>
    </>
  );
}

function GoogleIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.99.66-2.26 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}
