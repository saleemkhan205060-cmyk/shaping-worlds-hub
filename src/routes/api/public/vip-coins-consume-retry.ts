import { timingSafeEqual } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";
import { runVipCoinConsumeRetries } from "@/lib/vip-coins-consume-worker";

function hasSchedulerCredential(request: Request): boolean {
  const configured = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const supplied = (request.headers.get("authorization") ?? "").match(/^Bearer\s+(.+)$/i)?.[1] ?? "";
  if (!configured || !supplied) return false;
  const expectedBytes = Buffer.from(configured);
  const suppliedBytes = Buffer.from(supplied);
  return expectedBytes.length === suppliedBytes.length && timingSafeEqual(expectedBytes, suppliedBytes);
}

export const Route = createFileRoute("/api/public/vip-coins-consume-retry")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
          return Response.json({ error: "Scheduler is not configured" }, { status: 503 });
        }
        if (!hasSchedulerCredential(request)) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }
        try {
          const result = await runVipCoinConsumeRetries();
          return Response.json(result, { headers: { "Cache-Control": "no-store" } });
        } catch {
          console.error("[VIP Coins] scheduled consume retry failed");
          return Response.json({ error: "Consume retry could not be completed" }, { status: 503 });
        }
      },
      GET: async () => new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } }),
    },
  },
});
