import { createFileRoute } from "@tanstack/react-router";

/**
 * Retries Google Play consumption for purchases that were credited but not yet
 * consumed. Called on a schedule by the database, never by the app: any call
 * without the server's own scheduling credential is refused before any work.
 */
export const Route = createFileRoute("/api/public/vip-coins/consume-retry")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { isAuthorizedScheduleCall, runVipCoinConsumeRetries } = await import("@/lib/vip-coins-consume-worker");
        if (!isAuthorizedScheduleCall(request.headers.get("authorization"), process.env.SUPABASE_SERVICE_ROLE_KEY)) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }
        try {
          // Counts only: never tokens, member details or Google responses.
          return Response.json(await runVipCoinConsumeRetries());
        } catch (error) {
          console.error("[VIP Coins] consume retry failed", error instanceof Error ? error.message : "unknown error");
          return Response.json({ error: "Consume retry failed" }, { status: 500 });
        }
      },
    },
  },
});
