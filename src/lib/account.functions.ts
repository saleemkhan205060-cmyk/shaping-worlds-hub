import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// Deletes the signed-in user's own account. Never accepts a userId from the client.
export const deleteOwnAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { deleteAccountData } = await import("./account-deletion.server");
    await deleteAccountData(supabaseAdmin as never, context.userId);
    return { ok: true };
  });
