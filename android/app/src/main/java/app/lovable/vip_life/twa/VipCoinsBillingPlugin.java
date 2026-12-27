package app.lovable.vip_life.twa;

import android.util.Base64;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.ProductDetailsParams;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.QueryProductDetailsParams;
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
 * Google Play Billing bridge. Purchase launch is deliberately disabled until
 * backend verification, consume/reconciliation and explicit product activation.
 */
@CapacitorPlugin(name = "VipCoinsBilling")
public class VipCoinsBillingPlugin extends Plugin {
    private static final boolean PURCHASES_ENABLED = false;
    private BillingClient billingClient;
    private final Map<String, ProductDetails> productCache = new HashMap<>();
    private PluginCall activePurchaseCall;

    @Override
    public void load() {
        billingClient = BillingClient.newBuilder(getContext())
                .setListener((billingResult, purchases) -> handlePurchases(billingResult, purchases))
                .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                .enableAutoServiceReconnection()
                .build();
    }

    private void connect(PluginCall call, Runnable ready) {
        if (billingClient.isReady()) {
            ready.run();
            return;
        }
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
            call.reject("Provide between 1 and 20 product IDs.");
            return;
        }
        List<QueryProductDetailsParams.Product> products = new ArrayList<>();
        for (int i = 0; i < ids.length(); i++) {
            String id = ids.optString(i, "");
            if (id.isEmpty() || id.length() > 150) {
                call.reject("Invalid product ID.");
                return;
            }
            products.add(QueryProductDetailsParams.Product.newBuilder()
                    .setProductId(id).setProductType(BillingClient.ProductType.INAPP).build());
        }
        connect(call, () -> {
            QueryProductDetailsParams params = QueryProductDetailsParams.newBuilder().setProductList(products).build();
            billingClient.queryProductDetailsAsync(params, (result, queryResult) -> {
                if (result.getResponseCode() != BillingClient.BillingResponseCode.OK) {
                    call.reject("Product lookup failed.");
                    return;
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
                JSObject response = new JSObject();
                response.put("products", rows);
                call.resolve(response);
            });
        });
    }

    @PluginMethod
    public void purchase(PluginCall call) {
        if (!PURCHASES_ENABLED) {
            call.reject("VIP Coins purchases are disabled.");
            return;
        }
        call.reject("Purchases are not activated.");
    }

    private void handlePurchases(BillingResult result, List<Purchase> purchases) {
        PluginCall call = activePurchaseCall;
        if (call == null) return;
        if (result.getResponseCode() != BillingClient.BillingResponseCode.OK || purchases == null) {
            activePurchaseCall = null;
            call.reject("Google Play purchase did not complete.");
            return;
        }
        for (Purchase purchase : purchases) {
            if (purchase.getPurchaseState() == Purchase.PurchaseState.PENDING) {
                activePurchaseCall = null;
                call.reject("Purchase is pending. Coins are not credited yet.");
                return;
            }
            if (purchase.getPurchaseState() != Purchase.PurchaseState.PURCHASED) continue;
            JSObject response = new JSObject();
            response.put("purchaseToken", purchase.getPurchaseToken());
            response.put("products", new JSArray(purchase.getProducts()));
            response.put("purchaseState", "PURCHASED");
            activePurchaseCall = null;
            call.resolve(response);
            return;
        }
    }

    private String accountObfuscationId(String userId) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256")
                .digest(userId.getBytes(StandardCharsets.UTF_8));
        return Base64.encodeToString(digest, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
    }

    @Override
    protected void handleOnDestroy() {
        if (billingClient != null) billingClient.endConnection();
        super.handleOnDestroy();
    }
}
