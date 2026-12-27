import { Capacitor, registerPlugin } from "@capacitor/core";
import { supabase } from "@/integrations/supabase/client";
import { verifyVipCoinPlayPurchase } from "@/lib/vip-coins-purchase.functions";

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
  return verifyVipCoinPlayPurchase({
    data: { purchaseToken: purchase.purchaseToken, productId },
  });
}
