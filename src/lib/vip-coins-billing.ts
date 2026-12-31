import { Capacitor, registerPlugin } from "@capacitor/core";
import { supabase } from "@/integrations/supabase/client";
import { retryVipCoinPlayConsumption, verifyVipCoinPlayPurchase } from "@/lib/vip-coins-purchase.functions";

type PlayProduct = {
  productId: string;
  title: string;
  description: string;
  formattedPrice?: string;
  priceCurrencyCode?: string;
};

type NativePurchase = {
  purchaseToken: string;
  products: string[];
  purchaseState: "PURCHASED";
};

type VipCoinsBillingPlugin = {
  getProducts(options: { productIds: string[] }): Promise<{ products: PlayProduct[] }>;
  purchase(options: { productId: string; userId: string }): Promise<NativePurchase>;
  queryOwnedPurchases(): Promise<{ purchases: NativePurchase[] }>;
};

const VipCoinsBilling = registerPlugin<VipCoinsBillingPlugin>("VipCoinsBilling");

/** Read product metadata from Google Play. No purchase is initiated. */
export async function queryVipCoinPlayProducts(productIds: string[]): Promise<PlayProduct[]> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "android") return [];
  const safeIds = [...new Set(productIds
    .filter((id) => typeof id === "string" && id.trim())
    .map((id) => id.trim()))];
  if (!safeIds.length) return [];
  const result = await VipCoinsBilling.getProducts({ productIds: safeIds.slice(0, 20) });
  return result.products;
}

/**
 * Dormant end-to-end call chain. Native and database purchase switches remain
 * OFF, so this rejects before a Play purchase can be started.
 */
export async function startVipCoinPurchase(productId: string): Promise<unknown> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "android") {
    throw new Error("VIP Coins purchases are available only in the Android app.");
  }
  const { data: authData, error } = await supabase.auth.getUser();
  if (error || !authData.user) throw new Error("Sign in before purchasing VIP Coins.");

  // Native plugin independently rejects while PURCHASES_ENABLED is false.
  const purchase = await VipCoinsBilling.purchase({
    productId: productId.trim(),
    userId: authData.user.id,
  });
  if (purchase.purchaseState !== "PURCHASED" ||
      !purchase.purchaseToken ||
      !purchase.products.includes(productId)) {
    throw new Error("Google Play did not return a matching completed purchase.");
  }

  // The server verifies the token with Google and derives the member from
  // the authenticated Supabase request; no client-supplied coin amount.
  const verification = await verifyVipCoinPlayPurchase({
    data: { purchaseToken: purchase.purchaseToken, productId },
  });

  // If the first consume attempt was transiently unsuccessful, make one
  // authenticated retry while this purchase token is still in memory.
  // The server checks the existing credited ledger row before retrying, so
  // this path cannot issue a second wallet credit.
  if (
    verification &&
    typeof verification === "object" &&
    "consumptionPending" in verification &&
    verification.consumptionPending === true
  ) {
    const retry = await retryVipCoinPlayConsumption({
      data: { purchaseToken: purchase.purchaseToken },
    });
    return { ...verification, ...retry };
  }

  return verification;
}


/** Recover purchases still owned by Google Play after an app restart.
 * Every token is re-verified by the server; the client never credits coins.
 */
export async function recoverVipCoinPlayPurchases(): Promise<number> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "android") return 0;
  const { data: authData, error } = await supabase.auth.getUser();
  if (error || !authData.user) return 0;
  const { purchases } = await VipCoinsBilling.queryOwnedPurchases();
  let recovered = 0;
  for (const purchase of purchases) {
    if (purchase.purchaseState !== "PURCHASED" || !purchase.purchaseToken || purchase.products.length !== 1) continue;
    const productId = purchase.products[0];
    const verification = await verifyVipCoinPlayPurchase({
      data: { purchaseToken: purchase.purchaseToken, productId },
    });
    if (verification && typeof verification === "object" &&
        "consumptionPending" in verification && verification.consumptionPending === true) {
      await retryVipCoinPlayConsumption({ data: { purchaseToken: purchase.purchaseToken } });
    }
    recovered += 1;
  }
  return recovered;
}
