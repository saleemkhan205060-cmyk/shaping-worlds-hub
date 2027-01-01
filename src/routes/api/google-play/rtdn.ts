import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/google-play/rtdn")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleGooglePlayRtdn } = await import("@/lib/google-play-rtdn");
        return handleGooglePlayRtdn(request, {
          GOOGLE_PLAY_PACKAGE_NAME: process.env.GOOGLE_PLAY_PACKAGE_NAME ?? "",
          GOOGLE_PUBSUB_OIDC_AUDIENCE: process.env.GOOGLE_PUBSUB_OIDC_AUDIENCE ?? "",
          GOOGLE_PUBSUB_SERVICE_ACCOUNT_EMAIL: process.env.GOOGLE_PUBSUB_SERVICE_ACCOUNT_EMAIL ?? "",
        });
      },
      GET: async () => new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } }),
    },
  },
});
