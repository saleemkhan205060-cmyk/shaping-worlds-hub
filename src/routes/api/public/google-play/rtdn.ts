import { createFileRoute } from "@tanstack/react-router";

/**
 * Google Play refund and purchase notifications (Pub/Sub push).
 *
 * The caller is Google, not a signed-in member: the handler verifies Google's
 * signed identity token before anything is stored, only queues a review, and
 * never changes a coin balance.
 */
export const Route = createFileRoute("/api/public/google-play/rtdn")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleGooglePlayRtdn } = await import("@/lib/google-play-rtdn");
        return handleGooglePlayRtdn(request);
      },
    },
  },
});
