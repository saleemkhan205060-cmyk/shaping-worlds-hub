package app.lovable.vip_life.twa;

import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import com.android.billingclient.api.Purchase;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Google Play Billing bridge. Purchase launch is hard-disabled by default.
 * Do not enable until backend secrets, refund reconciliation and acceptance
 * tests are configured and a separate activation is approved.
 */
@CapacitorPlugin(name = "VipCoinsBilling")
public class VipCoinsBillingPlugin extends Plugin {
    private static final boolean PURCHASES_ENABLED = false;
    private BillingClient billingClient;
    private final Map<String, ProductDetails> productCache = new HashMap<>();
    private PluginCall pendingPurchaseCall;

    @Override
    public void load() {
        billingClient = BillingClient.newBuilder(getContext())
                .setListener(this::handlePurchases)
                .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                .enableAutoServiceReconnection()
                .build();
    }

    private void connect(PluginCall call, Runnable ready) {
        if (billingClient.isReady()) { ready.run(); return; }
        billingClient.startConnection(new BillingClientStateListener() {
            @Override public void onBillingSetupFinished(BillingResult result) {
                if (result.getResponseCode() == BillingClient.BillingResponseCode.OK) ready.run();
                else call.reject("Google Play Billing is unavailable.");
            }
            @Override public void onBillingServiceDisconnected() { }
        });
    }

    @PluginMethod
    public void getProducts(PluginCall call) {
        JSArray ids = call.getArray("productIds");
        if (ids == null || ids.length() == 0 || ids.length() > 20) {
            call.reject("Provide between 1 and 20 product IDs."); return;
        }
        List<QueryProductDetailsParams.Product> products = new ArrayList<>();
        for (int i = 0; i < ids.length(); i++) {
            String id = ids.optString(i, "");
            if (id.isEmpty() || id.length() > 150) { call.reject("Invalid product ID."); return; }
            products.add(QueryProductDetailsParams.Product.newBuilder()
                    .setProductId(id).setProductType(BillingClient.ProductType.INAPP).build());
        }
        connect(call, () -> billingClient.queryProductDetailsAsync(
                QueryProductDetailsParams.newBuilder().setProductList(products).build(),
                (result, queryResult) -> {
                    if (result.getResponseCode() != BillingClient.BillingResponseCode.OK) {
                        call.reject("Product lookup failed."); return;
                    }
                    JSArray rows = new JSArray();
                    for (ProductDetails detail : queryResult.getProductDetailsList()) {
                        productCache.put(detail.getProductId(), detail);
                        JSObject row = new JSObject();
                        row.put("productId", detail.getProductId());
                        row.put("title", detail.getTitle());
                        row.put("description", detail.getDescription());
                        if (detail.getOneTimePurchaseOfferDetails() != null) {
                            row.put("formattedPrice", detail.getOneTimePurchaseOfferDetails().getFormattedPrice());
                            row.put("priceCurrencyCode", detail.getOneTimePurchaseOfferDetails().getPriceCurrencyCode());
                        }
                        rows.put(row);
                    }
                    JSObject response = new JSObject(); response.put("products", rows); call.resolve(response);
                }));
    }

    /** Return currently owned one-time purchases so the web layer can recover
     * verification after an app restart. This does not grant coins locally.
     */
    @PluginMethod
    public void queryOwnedPurchases(PluginCall call) {
        connect(call, () -> billingClient.queryPurchasesAsync(
                QueryPurchasesParams.newBuilder()
                        .setProductType(BillingClient.ProductType.INAPP)
                        .build(),
                (result, purchases) -> {
                    if (result.getResponseCode() != BillingClient.BillingResponseCode.OK) {
                        call.reject("Google Play could not check owned purchases."); return;
                    }
                    JSArray rows = new JSArray();
                    for (Purchase purchase : purchases) {
                        if (purchase.getPurchaseState() != Purchase.PurchaseState.PURCHASED) continue;
                        JSObject row = new JSObject();
                        row.put("purchaseToken", purchase.getPurchaseToken());
                        row.put("products", new JSArray(purchase.getProducts()));
                        row.put("purchaseState", "PURCHASED");
                        rows.put(row);
                    }
                    JSObject response = new JSObject();
                    response.put("purchases", rows);
                    call.resolve(response);
                }));
    }

    @PluginMethod
    public void purchase(PluginCall call) {
        if (!PURCHASES_ENABLED) { call.reject("VIP Coins purchases are disabled."); return; }
        String productId = call.getString("productId", "");
        String userId = call.getString("userId", "");
        if (productId.isEmpty() || userId.isEmpty() || productId.length() > 150 || userId.length() > 64) {
            call.reject("A valid product and signed-in account are required."); return;
        }
        if (pendingPurchaseCall != null) { call.reject("A purchase is already in progress."); return; }
        connect(call, () -> {
            ProductDetails detail = productCache.get(productId);
            if (detail == null || detail.getOneTimePurchaseOfferDetails() == null) {
                call.reject("Refresh the product list before purchasing."); return;
            }
            try {
                String accountId = sha256Hex(userId);
                BillingFlowParams.ProductDetailsParams product =
                        BillingFlowParams.ProductDetailsParams.newBuilder()
                                .setProductDetails(detail).build();
                BillingFlowParams flow = BillingFlowParams.newBuilder()
                        .setProductDetailsParamsList(java.util.Collections.singletonList(product))
                        .setObfuscatedAccountId(accountId).build();
                pendingPurchaseCall = call;
                BillingResult launch = billingClient.launchBillingFlow(getActivity(), flow);
                if (launch.getResponseCode() != BillingClient.BillingResponseCode.OK) {
                    pendingPurchaseCall = null;
                    call.reject("Google Play could not open the purchase window.");
                }
            } catch (Exception error) {
                pendingPurchaseCall = null;
                call.reject("Could not prepare the secure purchase.");
            }
        });
    }

    private String sha256Hex(String value) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
        StringBuilder hex = new StringBuilder(digest.length * 2);
        for (byte b : digest) hex.append(String.format(java.util.Locale.ROOT, "%02x", b & 0xff));
        return hex.toString();
    }

    private void handlePurchases(BillingResult result, List<Purchase> purchases) {
        PluginCall call = pendingPurchaseCall;
        if (call == null) return;
        if (result.getResponseCode() != BillingClient.BillingResponseCode.OK || purchases == null) {
            pendingPurchaseCall = null; call.reject("Google Play purchase did not complete."); return;
        }
        for (Purchase purchase : purchases) {
            if (purchase.getPurchaseState() == Purchase.PurchaseState.PENDING) {
                pendingPurchaseCall = null; call.reject("Purchase is pending. No coins have been credited."); return;
            }
            if (purchase.getPurchaseState() != Purchase.PurchaseState.PURCHASED) continue;
            JSObject response = new JSObject();
            response.put("purchaseToken", purchase.getPurchaseToken());
            response.put("products", new JSArray(purchase.getProducts()));
            response.put("purchaseState", "PURCHASED");
            pendingPurchaseCall = null; call.resolve(response); return;
        }
        pendingPurchaseCall = null; call.reject("No completed purchase was returned.");
    }

    @Override
    protected void handleOnDestroy() {
        pendingPurchaseCall = null;
        if (billingClient != null) billingClient.endConnection();
        super.handleOnDestroy();
    }
}
