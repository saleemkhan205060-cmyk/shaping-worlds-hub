import { createFileRoute } from "@tanstack/react-router";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Cache-Control": "no-store",
};

// Intentionally public and read-only: expose only the existing public legal fields.
export const Route = createFileRoute("/api/public/legal")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers }),
      POST: async () => new Response(null, { status: 405, headers: { ...headers, Allow: "GET, OPTIONS" } }),
      GET: async () => {
        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data, error } = await supabaseAdmin
            .from("app_settings")
            .select("app_name,privacy_policy,terms,contact_email,contact_phone")
            .eq("id", 1)
            .maybeSingle();
          if (error) throw error;
          return Response.json(data ?? {
            app_name: "", privacy_policy: "", terms: "", contact_email: "", contact_phone: "",
          }, { headers });
        } catch {
          return Response.json({ error: "Legal content could not be loaded." }, { status: 503, headers });
        }
      },
    },
  },
});