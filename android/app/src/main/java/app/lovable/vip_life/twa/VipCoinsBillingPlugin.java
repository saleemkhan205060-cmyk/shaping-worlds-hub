package app.lovable.vip_life.twa;

import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayList;
import java.util.List;

/**
 * Safe, read-only foundation for VIP Coins Play Billing.
 * Purchase launch remains disabled until the complete verified flow is tested.
 */
@CapacitorPlugin(name = "VipCoinsBilling")
public class VipCoinsBillingPlugin extends Plugin {
    private static final boolean PURCHASES_ENABLED = false;
    private BillingClient billingClient;

    @Override
    public void load() {
        billingClient = BillingClient.newBuilder(getContext())
                .setListener((billingResult, purchases) -> {
                    // Never fulfil coins from an unverified native callback.
                })
                .enablePendingPurchases(
                        PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                .enableAutoServiceReconnection()
                .build();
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
                    .setProductId(id)
                    .setProductType(BillingClient.ProductType.INAPP)
                    .build());
        }

        if (billingClient.isReady()) {
            queryProducts(call, products);
            return;
        }
        billingClient.startConnection(new BillingClientStateListener() {
            @Override
            public void onBillingSetupFinished(BillingResult result) {
                if (result.getResponseCode() != BillingClient.BillingResponseCode.OK) {
                    call.reject("Google Play Billing is unavailable.");
                    return;
                }
                queryProducts(call, products);
            }

            @Override
            public void onBillingServiceDisconnected() { }
        });
    }

    private void queryProducts(PluginCall call, List<QueryProductDetailsParams.Product> products) {
        QueryProductDetailsParams params = QueryProductDetailsParams.newBuilder()
                .setProductList(products).build();
        billingClient.queryProductDetailsAsync(params, (result, queryResult) -> {
            if (result.getResponseCode() != BillingClient.BillingResponseCode.OK) {
                call.reject("Product lookup failed.");
                return;
            }
            JSArray rows = new JSArray();
            for (ProductDetails detail : queryResult.getProductDetailsList()) {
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
    }

    @PluginMethod
    public void purchase(PluginCall call) {
        if (!PURCHASES_ENABLED) {
            call.reject("VIP Coins purchases are disabled.");
            return;
        }
        call.reject("Purchase flow is not configured.");
    }

    @Override
    protected void handleOnDestroy() {
        if (billingClient != null) billingClient.endConnection();
        super.handleOnDestroy();
    }
}
