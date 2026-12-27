import { registerPlugin } from "@capacitor/core";

type PlayProduct = {
  productId: string;
  title: string;
  description: string;
  formattedPrice?: string;
  priceCurrencyCode?: string;
};

type VipCoinsBillingPlugin = {
  getProducts(options: { productIds: string[] }): Promise<{ products: PlayProduct[] }>;
  purchase(options: { productId: string }): Promise<never>;
};

const VipCoinsBilling = registerPlugin<VipCoinsBillingPlugin>("VipCoinsBilling");

/** Read-only product lookup. It does not enable or initiate a purchase. */
export async function queryVipCoinPlayProducts(productIds: string[]): Promise<PlayProduct[]> {
  if (!CapacitorPlatformIsAndroid()) return [];
  const safeIds = [...new Set(productIds.filter((id) => typeof id === "string" && id.trim()).map((id) => id.trim()))];
  if (!safeIds.length) return [];
  const result = await VipCoinsBilling.getProducts({ productIds: safeIds.slice(0, 20) });
  return result.products;
}

/** Purchases remain intentionally locked in both native and web layers. */
export async function startVipCoinPurchase(_productId: string): Promise<never> {
  throw new Error("VIP Coins purchases are disabled.");
}

function CapacitorPlatformIsAndroid(): boolean {
  return typeof window !== "undefined" && /Android/i.test(window.navigator.userAgent);
}
