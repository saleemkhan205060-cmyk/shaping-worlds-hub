import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { GA_MEASUREMENT_ID, initAnalytics, trackPageView } from "@/lib/analytics";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider } from "@/lib/i18n";
import { AppMessageNotifications } from "@/components/AppMessageNotifications";
import { NativeGoogleAuthBridge } from "@/components/NativeGoogleAuthBridge";
import { identifyLogRocketUser } from "@/lib/logrocket";
import { prepareNativeAds } from "@/lib/native-ad";
import { useAuth } from "@/hooks/use-auth";
import { ReferralCapture } from "@/components/coins/ReferralCapture";

import appCss from "../styles.css?url";

function useRegisterServiceWorker() {
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    if (!("serviceWorker" in navigator)) return;

    try {
      const getRegistrations = navigator.serviceWorker.getRegistrations;
      if (typeof getRegistrations !== "function") return;

      getRegistrations.call(navigator.serviceWorker)
        .then((registrations) => {
          // Temporarily disable only VIP Life's old app-shell worker. Do not
          // remove unrelated messaging workers that may share this origin.
          registrations.forEach((registration) => {
            const workerUrl =
              registration.active?.scriptURL ??
              registration.waiting?.scriptURL ??
              registration.installing?.scriptURL ??
              "";
            if (new URL(workerUrl, window.location.origin).pathname === "/sw.js") {
              void registration.unregister();
            }
          });
        })
        .catch(() => {
          // Service worker cleanup should never block the app from opening.
        });
    } catch {
      // Some Android WebViews expose partial service worker APIs.
    }
  }, []);
}


function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "theme-color", content: "#ffffff" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { title: "VIP Life" },
      { name: "description", content: "VIP Life — one platform for relationships. Watch, share, connect, and grow." },
      { name: "author", content: "VIP Life" },
      { property: "og:title", content: "VIP Life" },
      { property: "og:description", content: "VIP Life — one platform for relationships. Watch, share, connect, and grow." },
      { property: "og:type", content: "website" },
      { property: "og:image", content: "https://viplifes.com/og-image-v2.png" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: "VIP Life" },
      { name: "twitter:description", content: "VIP Life — one platform for relationships. Watch, share, connect, and grow." },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", type: "image/png", href: "/logo.png" },
      { rel: "manifest", href: "/manifest.json" },
      { rel: "apple-touch-icon", href: "/logo.png" },
    ],
    scripts: [
      { src: `https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`, async: true },
      // Website only. The Android app shows ads through AdMob, so the web ad
      // script must never load inside its WebView.
      ...(import.meta.env.VITE_NATIVE_SHELL
        ? []
        : [
            {
              src: "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-2264861631936875",
              async: true,
              crossOrigin: "anonymous" as const,
            },
          ]),
      {
        children: `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${GA_MEASUREMENT_ID}',{send_page_view:true});`,
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: React.ReactNode }) {
  // The Capacitor (Android) build renders this router client-side into #root of
  // capacitor/index.html, which already has its own <html>/<body>. Rendering the
  // document shell again makes React adopt the real <html>/<body> as host nodes
  // *above* its own container, so React's event system walks a container chain
  // that loops forever (getClosestInstanceFromNode). That is what froze the
  // WebView on the first text-input focus/selectionchange. Render a passthrough
  // shell natively instead; the static HTML already provides the document.
  if (import.meta.env.VITE_NATIVE_SHELL) {
    return (
      <>
        <HeadContent />
        {children}
      </>
    );
  }

  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <div id="app-root" style={{ display: "contents" }}>
          {children}
        </div>
        <Scripts />
      </body>
    </html>
  );
}


function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  useRegisterServiceWorker();

  const { user } = useAuth();
  React.useEffect(() => {
    identifyLogRocketUser(user?.id ?? null);
  }, [user?.id]);

  // Android app only: ask Google for ad consent at launch, before any ad is requested.
  React.useEffect(() => {
    prepareNativeAds();
  }, []);

  const pathname = useRouterState({ select: (s) => s.location.pathname });
  React.useEffect(() => {
    initAnalytics();
  }, []);
  React.useEffect(() => {
    trackPageView(pathname);
  }, [pathname]);


  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <NativeGoogleAuthBridge />
        <ReferralCapture />
        <AppMessageNotifications />
        <Outlet />
        <Toaster position="top-center" richColors />
      </I18nProvider>
    </QueryClientProvider>
  );
}

