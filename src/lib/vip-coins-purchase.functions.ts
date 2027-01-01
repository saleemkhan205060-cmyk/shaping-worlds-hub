import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertCoinAdmin } from "@/lib/coins.server";
import type { SupabaseClient } from "@supabase/supabase-js";

const inputSchema = z.object({
  purchaseToken: z.string().min(20).max(4096),
  productId: z.string().trim().min(1).max(120).regex(/^[a-zA-Z0-9._-]+$/),
});

type ServiceAccount = { client_email: string; private_key: string; token_uri?: string };
type PlayPurchase = {
  orderId?: string;
  acknowledgementState?: string;
  purchaseStateContext?: { purchaseState?: string };
  productLineItem?: Array<{ productId?: string; productOfferDetails?: { quantity?: number; consumptionState?: string } }>;
  obfuscatedExternalAccountId?: string;
};

async function encryptPurchaseToken(token: string): Promise<{ ciphertext: string; nonce: string; keyVersion: number }> {
  const { playTokenKey } = await import("./play-token-key.server");
  const key = playTokenKey(process.env.VIP_PLAY_TOKEN_ENCRYPTION_KEY);
  if (!key) {
    throw new Error("Secure Google Play consume retry is not configured");
  }
  const { createCipheriv, randomBytes } = await import("node:crypto");
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  const encrypted = Buffer.concat([cipher.update(token, "utf8"), cipher.final(), cipher.getAuthTag()]);
  return { ciphertext: encrypted.toString("hex"), nonce: nonce.toString("hex"), keyVersion: 1 };
}

function base64url(value: string | Buffer) {
  return Buffer.from(value).toString("base64url");
}

async function getGoogleAccessToken(account: ServiceAccount): Promise<string> {
  const { createSign } = await import("node:crypto");
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64url(JSON.stringify({
    iss: account.client_email,
    scope: "https://www.googleapis.com/auth/androidpublisher",
    aud: account.token_uri || "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }));
  const unsigned = header + "." + claim;
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned);
  signer.end();
  const assertion = unsigned + "." + signer.sign(account.private_key).toString("base64url");
  const response = await fetch(account.token_uri || "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!response.ok) throw new Error("Google Play authentication failed");
  const payload = await response.json() as { access_token?: string };
  if (!payload.access_token) throw new Error("Google Play did not return an access token");
  return payload.access_token;
}

/**
 * Verifies a one-time purchase with Google before the database can credit it.
 * Purchases remain blocked by the database setting until a separately approved
 * activation. The member ID is always taken from the verified Supabase session.
 */
export const verifyVipCoinPlayPurchase = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => inputSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const billingDb = supabaseAdmin as unknown as SupabaseClient;
    const { createHash } = await import("node:crypto");

    const { data: settings, error: settingsError } = await supabaseAdmin
      .from("coin_settings").select("enabled, purchases_enabled").eq("id", 1).single();
    if (settingsError) throw new Error("VIP Coins settings could not be checked");
    if (!settings?.enabled || !settings.purchases_enabled) {
      throw new Error("VIP Coins purchases are disabled");
    }

    const { data: packageRow, error: packageError } = await supabaseAdmin
      .from("coin_packages")
      .select("id, play_product_id")
      .eq("play_product_id", data.productId)
      .eq("enabled", true)
      .maybeSingle();
    if (packageError || !packageRow) throw new Error("This Google Play coin package is unavailable");

    const rawCredentials = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON;
    const packageName = process.env.GOOGLE_PLAY_PACKAGE_NAME;
    if (!rawCredentials || !packageName) throw new Error("Google Play server credentials are not configured");

    let account: ServiceAccount;
    try {
      account = JSON.parse(rawCredentials) as ServiceAccount;
    } catch {
      throw new Error("Google Play service account secret is invalid JSON");
    }
    if (!account.client_email || !account.private_key) {
      throw new Error("Google Play service account secret is incomplete");
    }
    if (packageName !== "app.lovable.vip_life.twa") {
      throw new Error("Google Play package name does not match VIP Life");
    }

    const accessToken = await getGoogleAccessToken(account);
    const googleUrl = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/purchases/productsv2/tokens/${encodeURIComponent(data.purchaseToken)}`;
    const googleResponse = await fetch(googleUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!googleResponse.ok) {
      // Never log or return the purchase token or Google's raw response.
      throw new Error(googleResponse.status === 404
        ? "Google Play purchase was not found"
        : "Google Play could not verify this purchase");
    }
    const purchase = await googleResponse.json() as PlayPurchase;
    if (purchase.purchaseStateContext?.purchaseState !== "PURCHASED") {
      throw new Error("Purchase is not completed; pending or canceled purchases receive no coins");
    }
    const purchasedLines = purchase.productLineItem ?? [];
    if (purchasedLines.length !== 1 ||
        purchasedLines[0].productId !== data.productId ||
        (purchasedLines[0].productOfferDetails?.quantity ?? 1) !== 1) {
      throw new Error("Google Play product or quantity does not match the selected coin package");
    }

    // Account binding is mandatory: the native BillingFlow must set this value
    // before launch. Never attach an unbound purchase to whichever account submits it.
    const expectedAccountId = createHash("sha256").update(context.userId).digest("hex").slice(0, 64);
    if (!purchase.obfuscatedExternalAccountId ||
        purchase.obfuscatedExternalAccountId !== expectedAccountId) {
      throw new Error("This purchase is not securely linked to the signed-in VIP Life account");
    }

    const tokenHash = createHash("sha256").update(data.purchaseToken).digest("hex");
    const { data: credited, error: creditError } = await supabaseAdmin.rpc(
      "coin_play_credit_verified" as never,
      {
        _user_id: context.userId,
        _package_id: packageRow.id,
        _product_id: data.productId,
        _purchase_token_hash: tokenHash,
        _order_id: purchase.orderId ?? null,
      } as never,
    );
    if (creditError) throw new Error("Purchase verified but coin credit was not completed; contact support before retrying");

    // Persist an encrypted token for the scheduled worker. The plaintext token
    // is never written to the database or logs.
    try {
      const encrypted = await encryptPurchaseToken(data.purchaseToken);
      const { error: tokenStoreError } = await billingDb.from("coin_play_purchases")
        .update({
          purchase_token_ciphertext: encrypted.ciphertext,
          purchase_token_nonce: encrypted.nonce,
          purchase_token_key_version: encrypted.keyVersion,
        })
        .eq("purchase_token_hash", tokenHash)
        .eq("user_id", context.userId)
        .eq("status", "credited");
      if (tokenStoreError) throw new Error("Encrypted purchase token could not be stored");
    } catch {
      // Credit is already idempotently recorded; client retry remains available.
      return { ...(credited as Record<string, unknown>), consumptionPending: true, automaticRetryConfigured: false };
    }

    // Consume only after the database confirms the idempotent credit operation.
    // A failed consume is retryable and must not trigger another wallet credit.
    const consumeUrl = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/purchases/products/${encodeURIComponent(data.productId)}/tokens/${encodeURIComponent(data.purchaseToken)}:consume`;
    const consumeResponse = await fetch(consumeUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: "{}",
    });
    if (!consumeResponse.ok) {
      // If Google already consumed it, reconcile locally; otherwise leave a
      // durable pending row for the authenticated retry job.
      const statusResponse = await fetch(googleUrl, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (statusResponse.ok) {
        const status = await statusResponse.json() as PlayPurchase;
        const line = status.productLineItem?.[0];
        if (status.productLineItem?.[0]?.productOfferDetails?.consumptionState === "CONSUMPTION_STATE_CONSUMED") {
          const { error: markError } = await supabaseAdmin.rpc(
            "coin_play_mark_consumed" as never,
            { _purchase_token_hash: tokenHash } as never,
          );
          if (markError) throw new Error("Purchase was consumed but its status could not be reconciled");
          return { ...(credited as Record<string, unknown>), consumptionPending: false };
        }
      }
      return { ...(credited as Record<string, unknown>), consumptionPending: true };
    }
    const { error: markError } = await supabaseAdmin.rpc(
      "coin_play_mark_consumed" as never,
      { _purchase_token_hash: tokenHash } as never,
    );
    if (markError) {
      // Google has consumed it; the next verification request can reconcile it.
      return { ...(credited as Record<string, unknown>), consumptionPending: true };
    }
    return { ...(credited as Record<string, unknown>), consumptionPending: false };
  });


const consumeRetrySchema = z.object({
  purchaseToken: z.string().min(20).max(4096),
});

/**
 * Retry consumption for a purchase already credited by this server.
 * The token fingerprint must match the authenticated member's ledger row.
 */
export const retryVipCoinPlayConsumption = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => consumeRetrySchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const billingDb = supabaseAdmin as unknown as SupabaseClient;
    const { createHash } = await import("node:crypto");
    const tokenHash = createHash("sha256").update(data.purchaseToken).digest("hex");
    const { data: row, error: rowError } = await billingDb
      .from("coin_play_purchases")
      .select("user_id, product_id, status, consumption_state")
      .eq("purchase_token_hash", tokenHash)
      .maybeSingle();
    if (rowError || !row || row.user_id !== context.userId || row.status !== "credited") {
      throw new Error("No matching credited purchase is available for consumption retry");
    }
    if (row.consumption_state === "consumed") return { consumptionPending: false };

    const rawCredentials = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON;
    const packageName = process.env.GOOGLE_PLAY_PACKAGE_NAME;
    if (!rawCredentials || packageName !== "app.lovable.vip_life.twa") {
      throw new Error("Google Play server credentials are not configured correctly");
    }
    let account: ServiceAccount;
    try { account = JSON.parse(rawCredentials) as ServiceAccount; }
    catch { throw new Error("Google Play service account secret is invalid JSON"); }
    if (!account.client_email || !account.private_key) {
      throw new Error("Google Play service account secret is incomplete");
    }

    const accessToken = await getGoogleAccessToken(account);
    const base = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/purchases/products/${encodeURIComponent(row.product_id)}/tokens/${encodeURIComponent(data.purchaseToken)}`;
    const response = await fetch(base + ":consume", {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: "{}",
    });
    if (!response.ok) {
      const statusResponse = await fetch(
        `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/purchases/productsv2/tokens/${encodeURIComponent(data.purchaseToken)}`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      if (statusResponse.ok) {
        const status = await statusResponse.json() as PlayPurchase;
        if (status.productLineItem?.[0]?.productOfferDetails?.consumptionState !== "CONSUMPTION_STATE_CONSUMED") {
          return { consumptionPending: true };
        }
      } else {
        return { consumptionPending: true };
      }
    }
    const { error: markError } = await supabaseAdmin.rpc(
      "coin_play_mark_consumed" as never,
      { _purchase_token_hash: tokenHash } as never,
    );
    if (markError) throw new Error("Consumption completed but status could not be saved");
    return { consumptionPending: false };
  });


const confirmRefundSchema = z.object({
  pubsubMessageId: z.string().trim().min(1).max(200),
});

/**
 * Admin review action for a queued Google Play void notification.
 * The purchase token is decrypted server-side and independently checked
 * against Android Publisher's voided-purchases API before any wallet reversal.
 */
export const confirmVipCoinPlayRefund = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => confirmRefundSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const billingDb = supabaseAdmin as unknown as SupabaseClient;
    const { createDecipheriv } = await import("node:crypto");
    await assertCoinAdmin(context.supabase, context.userId);

    const { data: event, error: eventError } = await billingDb
      .from("coin_play_rtdn_events")
      .select("pubsub_message_id, notification_kind, notification_type, purchase_token_hash, product_id, processing_state")
      .eq("pubsub_message_id", data.pubsubMessageId)
      .maybeSingle();
    if (eventError || !event ||
        event.notification_kind !== "voided_purchase" ||
        event.processing_state !== "review_required" ||
        event.notification_type === 2 ||
        !event.purchase_token_hash || !event.product_id) {
      throw new Error("No matching Google Play voided-purchase review is available");
    }

    const { data: purchase, error: purchaseError } = await billingDb
      .from("coin_play_purchases")
      .select("purchase_token_ciphertext, purchase_token_nonce, purchase_token_key_version, status, purchased_at, order_id")
      .eq("purchase_token_hash", event.purchase_token_hash)
      .eq("product_id", event.product_id)
      .maybeSingle();
    if (purchaseError || !purchase || purchase.status !== "credited" ||
        !purchase.purchase_token_ciphertext || !purchase.purchase_token_nonce ||
        purchase.purchase_token_key_version !== 1) {
      throw new Error("The purchase is unavailable for secure refund verification");
    }

    const { playTokenKey } = await import("./play-token-key.server");
    const key = playTokenKey(process.env.VIP_PLAY_TOKEN_ENCRYPTION_KEY);
    if (!key) {
      throw new Error("Secure Google Play token decryption is not configured");
    }
    const packed = Buffer.from(purchase.purchase_token_ciphertext, "hex");
    if (packed.length <= 16) throw new Error("Encrypted purchase token is invalid");
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(purchase.purchase_token_nonce, "hex"),
    );
    decipher.setAuthTag(packed.subarray(packed.length - 16));
    const token = Buffer.concat([
      decipher.update(packed.subarray(0, packed.length - 16)),
      decipher.final(),
    ]).toString("utf8");

    const rawCredentials = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON;
    const packageName = process.env.GOOGLE_PLAY_PACKAGE_NAME;
    if (!rawCredentials || packageName !== "app.lovable.vip_life.twa") {
      throw new Error("Google Play server credentials are not configured correctly");
    }
    let account: ServiceAccount;
    try { account = JSON.parse(rawCredentials) as ServiceAccount; }
    catch { throw new Error("Google Play service account secret is invalid JSON"); }
    if (!account.client_email || !account.private_key) {
      throw new Error("Google Play service account secret is incomplete");
    }

    const accessToken = await getGoogleAccessToken(account);
    const statusUrl = new URL(
      `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/purchases/productsv2/tokens/${encodeURIComponent(token)}`
    );
    const statusResponse = await fetch(statusUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!statusResponse.ok) throw new Error("Google Play could not verify the product details");
    const purchaseStatus = await statusResponse.json() as {
      orderId?: string;
      productLineItem?: Array<{ productId?: string }>;
    };
    const productMatches = purchaseStatus.productLineItem?.some((item) => item.productId === event.product_id);
    if (!productMatches || (purchase.order_id && purchaseStatus.orderId && purchase.order_id !== purchaseStatus.orderId)) {
      throw new Error("Google Play product or order does not match the stored purchase");
    }

    const voidedUrl = new URL(
      `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/purchases/voidedpurchases`,
    );
    voidedUrl.searchParams.set("maxResults", "1000");
    voidedUrl.searchParams.set("includeQuantityBasedPartialRefund", "true");
    // Voided Purchases startTime filters when Google recorded the void, not when the order was purchased.
    voidedUrl.searchParams.set("startTime", String(Math.max(0, Date.now() - 30 * 86_400_000)));
    voidedUrl.searchParams.set("endTime", String(Date.now()));
    type VoidedPurchasePage = {
      voidedPurchases?: Array<{ purchaseToken?: string; orderId?: string; voidedQuantity?: number }>;
      tokenPagination?: { nextPageToken?: string };
    };
    let verifiedVoid = false;
    // The token query parameter is the API pagination cursor, not a purchase-token filter.
    // Walk a bounded number of pages and match the exact token/order.
    for (let page = 0; page < 5 && !verifiedVoid; page += 1) {
      const googleResponse = await fetch(voidedUrl, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!googleResponse.ok) throw new Error("Google Play could not confirm the voided purchase");
      const voidedPayload = await googleResponse.json() as VoidedPurchasePage;
      verifiedVoid = (voidedPayload.voidedPurchases ?? []).some((item) =>
        item.purchaseToken === token &&
        item.voidedQuantity == null &&
        (!purchase.order_id || !item.orderId || item.orderId === purchase.order_id)
      );
      const nextPageToken = voidedPayload.tokenPagination?.nextPageToken;
      if (!verifiedVoid && nextPageToken) voidedUrl.searchParams.set("token", nextPageToken);
      else break;
    }
    if (!verifiedVoid) {
      throw new Error("Google Play has not confirmed a full void. Partial quantity refunds require manual review.");
    }

    const { data: reversal, error: reversalError } = await billingDb.rpc(
      "coin_play_apply_confirmed_refund" as never,
      {
        _purchase_token_hash: event.purchase_token_hash,
        _pubsub_message_id: event.pubsub_message_id,
        _confirmed_by: context.userId,
      } as never,
    );
    if (reversalError) throw new Error("Verified refund could not be recorded in the reversal ledger");
    return reversal;
  });


export type VipCoinRefundReview = {
  pubsub_message_id: string;
  product_id: string | null;
  notification_type: number | null;
  event_time_millis: number | null;
  received_at: string;
  purchase: null | {
    user_id: string;
    package_id: string;
    coins_credited: number;
    status: string;
    order_id: string | null;
    purchased_at: string;
  };
};

/** Admin-only read model. Never returns purchase tokens or encrypted token material. */
export const listVipCoinRefundReviews = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertCoinAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const billingDb = supabaseAdmin as unknown as SupabaseClient;
    const { data: events, error: eventsError } = await billingDb
      .from("coin_play_rtdn_events")
      .select("pubsub_message_id, product_id, notification_type, event_time_millis, received_at, purchase_token_hash")
      .eq("notification_kind", "voided_purchase")
      .eq("processing_state", "review_required")
      .order("received_at", { ascending: false })
      .limit(100);
    if (eventsError) throw new Error("Refund review queue could not be loaded");
    const hashes = (events ?? [])
      .map((event) => event.purchase_token_hash)
      .filter((value): value is string => typeof value === "string");
    const { data: purchases, error: purchasesError } = hashes.length
      ? await billingDb.from("coin_play_purchases")
          .select("purchase_token_hash, user_id, package_id, coins_credited, status, order_id, purchased_at")
          .in("purchase_token_hash", hashes)
      : { data: [], error: null };
    if (purchasesError) throw new Error("Refund purchase details could not be loaded");
    const byHash = new Map((purchases ?? []).map((purchase) => [purchase.purchase_token_hash, purchase]));
    return (events ?? []).map((event) => {
      const purchase = event.purchase_token_hash ? byHash.get(event.purchase_token_hash) : null;
      return {
        pubsub_message_id: event.pubsub_message_id,
        product_id: event.product_id,
        notification_type: event.notification_type,
        event_time_millis: event.event_time_millis,
        received_at: event.received_at,
        purchase: purchase ? {
          user_id: purchase.user_id,
          package_id: purchase.package_id,
          coins_credited: Number(purchase.coins_credited),
          status: purchase.status,
          order_id: purchase.order_id,
          purchased_at: purchase.purchased_at,
        } : null,
      } satisfies VipCoinRefundReview;
    });
  });
