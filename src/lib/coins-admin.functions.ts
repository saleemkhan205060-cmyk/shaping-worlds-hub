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
