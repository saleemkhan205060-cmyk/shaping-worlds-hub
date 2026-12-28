import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  activityRewardSchema,
  coinAdjustmentSchema,
  coinPackageSchema,
  coinSettingsSchema,
  COIN_KINDS,
  spendItemSchema,
} from "@/lib/coin-rules";
import {
  adjustCoins,
  assertCoinAdmin,
  cancelEntitlement,
  readCoinActivity,
  readCoinConfig,
  readTransactions,
  readWallets,
  rejectReferral,
  removeCoinPackage,
  removeSpendItem,
  saveActivityReward,
  saveCoinPackage,
  saveCoinSettings,
  saveSpendItem,
} from "@/lib/coins.server";

const idSchema = z.object({ id: z.string().uuid() });
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const getCoinConfig = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertCoinAdmin(context.supabase, context.userId);
    return readCoinConfig();
  });

export const updateCoinSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => coinSettingsSchema.parse(d))
  .handler(async ({ context, data }) => {
    await assertCoinAdmin(context.supabase, context.userId);
    await saveCoinSettings(context.userId, data);
    return { ok: true };
  });

export const updateActivityReward = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => activityRewardSchema.parse(d))
  .handler(async ({ context, data }) => {
    await assertCoinAdmin(context.supabase, context.userId);
    await saveActivityReward(context.userId, data);
    return { ok: true };
  });

export const upsertCoinPackage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => coinPackageSchema.parse(d))
  .handler(async ({ context, data }) => {
    await assertCoinAdmin(context.supabase, context.userId);
    await saveCoinPackage(context.userId, data);
    return { ok: true };
  });

export const deleteCoinPackage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => idSchema.parse(d))
  .handler(async ({ context, data }) => {
    await assertCoinAdmin(context.supabase, context.userId);
    await removeCoinPackage(context.userId, data.id);
    return { ok: true };
  });

export const upsertSpendItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => spendItemSchema.parse(d))
  .handler(async ({ context, data }) => {
    await assertCoinAdmin(context.supabase, context.userId);
    await saveSpendItem(context.userId, data);
    return { ok: true };
  });

export const deleteSpendItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => idSchema.parse(d))
  .handler(async ({ context, data }) => {
    await assertCoinAdmin(context.supabase, context.userId);
    await removeSpendItem(context.userId, data.id);
    return { ok: true };
  });

export const listCoinWallets = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        search: z.string().max(80).default(""),
        page: z.number().int().min(0).max(100000).default(0),
        holdersOnly: z.boolean().default(false),
      })
      .parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertCoinAdmin(context.supabase, context.userId);
    return readWallets(data);
  });

export const listCoinTransactions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        userId: z.string().uuid().optional(),
        kind: z.enum(COIN_KINDS).optional(),
        from: day.optional(),
        to: day.optional(),
        page: z.number().int().min(0).max(100000).default(0),
      })
      .parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertCoinAdmin(context.supabase, context.userId);
    return readTransactions(data);
  });

export const adjustMemberCoins = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => coinAdjustmentSchema.parse(d))
  .handler(async ({ context, data }) => {
    await assertCoinAdmin(context.supabase, context.userId);
    return adjustCoins(context.userId, data);
  });

const decision = z.object({ id: z.string().uuid(), reason: z.string().trim().min(3, "Enter a reason").max(500) });

export const listCoinActivity = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        list: z.enum(["referrals", "gifts", "boosts"]),
        page: z.number().int().min(0).max(100000).default(0),
      })
      .parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertCoinAdmin(context.supabase, context.userId);
    return readCoinActivity(data);
  });

export const rejectCoinReferral = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => decision.parse(d))
  .handler(async ({ context, data }) => {
    await assertCoinAdmin(context.supabase, context.userId);
    await rejectReferral(context.userId, data);
    return { ok: true };
  });

export const cancelCoinEntitlement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => decision.parse(d))
  .handler(async ({ context, data }) => {
    await assertCoinAdmin(context.supabase, context.userId);
    await cancelEntitlement(context.userId, data);
    return { ok: true };
  });


const profileDesignSchema = z.object({
  id: z.string().uuid().optional(),
  design_type: z.enum(["frame", "cover", "decoration"]),
  name: z.string().trim().min(1).max(80),
  description: z.string().max(500).nullable(),
  asset_url: z.string().url().max(2048),
  preview_url: z.string().url().max(2048).nullable(),
  cost: z.number().int().min(1).max(10_000_000),
  enabled: z.boolean(),
  sort_order: z.number().int().min(0).max(9999),
});

export type ProfileDesignAdminRow = {
  id: string;
  design_type: "frame" | "cover" | "decoration";
  name: string;
  description: string | null;
  asset_url: string;
  preview_url: string | null;
  cost: number;
  enabled: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

// The profile-design table comes from migration 0017, which the generated
// database types do not list until it is applied, so it is reached through an
// untyped view of the same admin client and typed by ProfileDesignAdminRow.
const designsAdmin = (client: unknown) => client as SupabaseClient;

export const listProfileDesignsAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertCoinAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await designsAdmin(supabaseAdmin).from("coin_profile_designs").select("*")
      .order("design_type").order("sort_order").order("created_at");
    if (error) throw new Error(error.message);
    return (data ?? []) as ProfileDesignAdminRow[];
  });

export const saveProfileDesignAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => profileDesignSchema.parse(d))
  .handler(async ({ context, data }) => {
    await assertCoinAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { id, ...row } = data;
    const query = id
      ? designsAdmin(supabaseAdmin).from("coin_profile_designs").update(row).eq("id", id).select("id")
      : designsAdmin(supabaseAdmin).from("coin_profile_designs").insert(row).select("id");
    const { data: saved, error } = await query;
    if (error) throw new Error(error.message);
    if (!saved?.length) throw new Error("Profile design not found.");
    return { id: String((saved[0] as { id: string }).id) };
  });

 
export const deleteProfileDesignAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    await assertCoinAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = designsAdmin(supabaseAdmin);
    const { count, error: ownershipError } = await admin
      .from("coin_profile_design_ownership")
      .select("id", { count: "exact", head: true })
      .eq("design_id", data.id);
    if (ownershipError) throw new Error(ownershipError.message);
    if ((count ?? 0) > 0) {
      throw new Error("This design has purchase history and cannot be deleted. Disable it to keep member entitlements and the Coin ledger safe.");
    }
    const { count: activeCount, error: activeError } = await admin
      .from("coin_profile_design_active")
      .select("user_id", { count: "exact", head: true })
      .eq("design_id", data.id);
    if (activeError) throw new Error(activeError.message);
    if ((activeCount ?? 0) > 0) {
      throw new Error("This design is currently active on a member profile. Remove active selections before deleting it.");
    }
    const { data: deleted, error } = await admin
      .from("coin_profile_designs")
      .delete()
      .eq("id", data.id)
      .select("id");
    if (error) throw new Error(error.message);
    if (!deleted?.length) throw new Error("Profile design not found.");
    return { id: data.id };
  });
