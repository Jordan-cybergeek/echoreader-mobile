package za.co.echoreader.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.webkit.JavascriptInterface;
import com.android.billingclient.api.AcknowledgePurchaseParams;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

/**
 * Google Play Billing bridge for the app's Plans screen.
 *
 * The phone app only starts the store purchase and hands the purchase token
 * back to the web app. The server verifies every purchase with Google Play
 * before a plan changes. Nothing in this bridge can unlock a plan by itself.
 * Only subscriptions are handled here.
 */
public final class BillingBridge {
    public interface Page { void run(String script); }

    private static final long ACK_RETRY_MS = 4000;

    private final Activity activity;
    private final Page page;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Map<String, String> planToProduct = new HashMap<>();
    private final Map<String, String> productToPlan = new HashMap<>();
    private final Map<String, String> prices = new HashMap<>();
    private final List<Job> waiting = new ArrayList<>();
    private BillingClient client;
    private boolean connecting;
    private volatile boolean ended;

    private static final class Job {
        final Consumer<BillingClient> action;
        final Runnable unavailable;
        Job(Consumer<BillingClient> action, Runnable unavailable) {
            this.action = action;
            this.unavailable = unavailable;
        }
    }

    BillingBridge(Activity activity, Page page) {
        this.activity = activity;
        this.page = page;
    }

    void start() {
        main.post(() -> {
            if (ended || client != null) return;
            client = BillingClient.newBuilder(activity.getApplicationContext())
                .setListener(this::onPurchasesUpdated)
                .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                .enableAutoServiceReconnection()
                .build();
        });
    }

    void shutdown() {
        ended = true;
        main.post(() -> {
            waiting.clear();
            if (client != null) {
                try { client.endConnection(); } catch (RuntimeException ignored) { }
                client = null;
            }
        });
    }

    /** Run an action on the main thread with a ready billing client. */
    private void withClient(Consumer<BillingClient> action, Runnable unavailable) {
        main.post(() -> {
            if (ended || client == null) { unavailable.run(); return; }
            if (client.isReady()) { action.accept(client); return; }
            waiting.add(new Job(action, unavailable));
            if (connecting) return;
            connecting = true;
            client.startConnection(new BillingClientStateListener() {
                @Override public void onBillingSetupFinished(BillingResult result) {
                    connecting = false;
                    List<Job> jobs = new ArrayList<>(waiting);
                    waiting.clear();
                    if (ended || client == null) return;
                    if (result.getResponseCode() == BillingClient.BillingResponseCode.OK && client.isReady()) {
                        for (Job job : jobs) job.action.accept(client);
                    } else {
                        for (Job job : jobs) job.unavailable.run();
                    }
                }
                @Override public void onBillingServiceDisconnected() { connecting = false; }
            });
        });
    }

    /* ---------------------------- Web page interface ---------------------------- */

    /** The web app passes the active store product IDs: {"plus":"product_id",...}. */
    @JavascriptInterface
    public void setProducts(String json) {
        try {
            JSONObject map = new JSONObject(json == null || json.isEmpty() ? "{}" : json);
            Map<String, String> forward = new HashMap<>();
            Map<String, String> back = new HashMap<>();
            Iterator<String> keys = map.keys();
            while (keys.hasNext()) {
                String plan = keys.next();
                String product = map.optString(plan, "").trim();
                if (plan.isEmpty() || product.isEmpty()) continue;
                forward.put(plan, product);
                back.put(product, plan);
            }
            synchronized (this) {
                planToProduct.clear();
                planToProduct.putAll(forward);
                productToPlan.clear();
                productToPlan.putAll(back);
                prices.clear();
            }
            refreshPrices();
        } catch (JSONException ignored) { }
    }

    /** Store price text for a plan, or an empty string when not known yet. */
    @JavascriptInterface
    public String productPrice(String planKey) {
        synchronized (this) {
            String product = planToProduct.get(planKey);
            if (product == null) return "";
            String price = prices.get(product);
            return price == null ? "" : price;
        }
    }

    /** Start the Google Play purchase sheet for one plan. */
    @JavascriptInterface
    public void subscribe(final String planKey, final String accountToken) {
        final String key = planKey == null ? "" : planKey.trim();
        final String token = accountToken == null ? "" : accountToken.trim();
        final String productId;
        synchronized (this) { productId = planToProduct.get(key); }
        if (productId == null || productId.isEmpty()) {
            emitPurchase("error", key, "", "", "This plan is not set up in Google Play yet.");
            return;
        }
        if (token.isEmpty() || token.length() > 64) {
            emitPurchase("error", key, productId, "", "Please sign in again and try once more.");
            return;
        }
        withClient(c -> {
            QueryProductDetailsParams params = QueryProductDetailsParams.newBuilder()
                .setProductList(Collections.singletonList(QueryProductDetailsParams.Product.newBuilder()
                    .setProductId(productId)
                    .setProductType(BillingClient.ProductType.SUBS)
                    .build()))
                .build();
            c.queryProductDetailsAsync(params, (result, details) -> {
                List<ProductDetails> list = details == null ? null : details.getProductDetailsList();
                if (result.getResponseCode() != BillingClient.BillingResponseCode.OK || list == null || list.isEmpty()) {
                    emitPurchase("error", key, productId, "", "This plan is not ready in Google Play yet. Please try again later.");
                    return;
                }
                final ProductDetails item = list.get(0);
                final BillingClient billing = c;
                main.post(() -> {
                    if (ended) return;
                    BillingFlowParams.ProductDetailsParams.Builder itemParams =
                        BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(item);
                    String offer = offerToken(item);
                    if (!offer.isEmpty()) itemParams.setOfferToken(offer);
                    BillingFlowParams flow = BillingFlowParams.newBuilder()
                        .setObfuscatedAccountId(token)
                        .setProductDetailsParamsList(Collections.singletonList(itemParams.build()))
                        .build();
                    BillingResult launch = billing.launchBillingFlow(activity, flow);
                    if (launch.getResponseCode() != BillingClient.BillingResponseCode.OK) {
                        emitPurchase("error", key, productId, "", friendlyMessage(launch));
                    }
                });
            });
        }, () -> emitPurchase("error", key, productId, "", "Google Play is not available on this phone right now."));
    }

    /** Ask Google Play for active subscriptions on this phone. */
    @JavascriptInterface
    public void restorePurchases() {
        withClient(c -> c.queryPurchasesAsync(
            QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.SUBS).build(),
            (result, purchases) -> {
                if (result.getResponseCode() != BillingClient.BillingResponseCode.OK) {
                    emitRestore("error", new JSONArray(), friendlyMessage(result));
                    return;
                }
                List<Purchase> active = new ArrayList<>();
                if (purchases != null) {
                    for (Purchase purchase : purchases) {
                        if (purchase != null && purchase.getPurchaseState() == Purchase.PurchaseState.PURCHASED) active.add(purchase);
                    }
                }
                if (active.isEmpty()) { emitRestore("ok", new JSONArray(), ""); return; }
                JSONArray out = new JSONArray();
                List<Purchase> unacknowledged = new ArrayList<>();
                for (Purchase purchase : active) {
                    String productId = firstProductId(purchase);
                    String planKey;
                    synchronized (this) { planKey = productToPlan.getOrDefault(productId, ""); }
                    try {
                        JSONObject item = new JSONObject();
                        item.put("product_id", productId);
                        item.put("plan_key", planKey);
                        item.put("purchase_token", purchase.getPurchaseToken());
                        item.put("order_id", purchase.getOrderId() == null ? "" : purchase.getOrderId());
                        out.put(item);
                    } catch (JSONException ignored) { }
                    if (!purchase.isAcknowledged()) unacknowledged.add(purchase);
                }
                if (unacknowledged.isEmpty()) { emitRestore("ok", out, ""); return; }
                acknowledgeEach(unacknowledged, 0, () -> emitRestore("ok", out, ""));
            }), () -> emitRestore("error", new JSONArray(), "Google Play is not available on this phone right now."));
    }

    /** Open the Google Play subscriptions page in the browser. */
    @JavascriptInterface
    public void manageSubscription() {
        main.post(() -> {
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/account/subscriptions"));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(intent);
            } catch (RuntimeException ignored) { }
        });
    }

    /* ------------------------------- Store callbacks ------------------------------- */

    private void onPurchasesUpdated(BillingResult result, List<Purchase> purchases) {
        if (ended) return;
        if (result.getResponseCode() == BillingClient.BillingResponseCode.OK) {
            if (purchases == null || purchases.isEmpty()) {
                emitPurchase("error", "", "", "", "Google Play did not return a purchase. Please try again.");
                return;
            }
            for (Purchase purchase : purchases) {
                String productId = firstProductId(purchase);
                String planKey;
                synchronized (this) { planKey = productToPlan.getOrDefault(productId, ""); }
                if (purchase.getPurchaseState() == Purchase.PurchaseState.PURCHASED) {
                    final String plan = planKey; final String product = productId;
                    final String token = purchase.getPurchaseToken();
                    if (purchase.isAcknowledged()) {
                        emitPurchase("purchased", plan, product, token, "Purchase complete.");
                    } else {
                        acknowledge(token, 3, () -> emitPurchase("purchased", plan, product, token, "Purchase complete."));
                    }
                } else if (purchase.getPurchaseState() == Purchase.PurchaseState.PENDING) {
                    emitPurchase("pending", planKey, productId, purchase.getPurchaseToken(),
                        "Your payment is pending. Your plan updates when Google Play confirms it.");
                } else {
                    emitPurchase("error", planKey, productId, purchase.getPurchaseToken(),
                        "The purchase is not complete. Please try again.");
                }
            }
        } else if (result.getResponseCode() == BillingClient.BillingResponseCode.USER_CANCELED) {
            emitPurchase("cancelled", "", "", "", "Purchase cancelled. No money was taken.");
        } else {
            emitPurchase("error", "", "", "", friendlyMessage(result));
        }
    }

    /** Acknowledge a purchase so Google Play does not refund it after three days. */
    private void acknowledge(final String purchaseToken, final int triesLeft, final Runnable done) {
        withClient(c -> c.acknowledgePurchase(
            AcknowledgePurchaseParams.newBuilder().setPurchaseToken(purchaseToken).build(),
            result -> {
                if (result.getResponseCode() == BillingClient.BillingResponseCode.OK || triesLeft <= 1) {
                    done.run();
                    return;
                }
                main.postDelayed(() -> acknowledge(purchaseToken, triesLeft - 1, done), ACK_RETRY_MS);
            }), done);
    }

    private void acknowledgeEach(final List<Purchase> purchases, final int index, final Runnable done) {
        if (index >= purchases.size()) { done.run(); return; }
        acknowledge(purchases.get(index).getPurchaseToken(), 2, () -> acknowledgeEach(purchases, index + 1, done));
    }

    /* ---------------------------------- Products ---------------------------------- */

    private void refreshPrices() {
        final List<String> products;
        synchronized (this) { products = new ArrayList<>(planToProduct.values()); }
        if (products.isEmpty()) return;
        withClient(c -> {
            List<QueryProductDetailsParams.Product> items = new ArrayList<>();
            for (String id : products) {
                items.add(QueryProductDetailsParams.Product.newBuilder()
                    .setProductId(id)
                    .setProductType(BillingClient.ProductType.SUBS)
                    .build());
            }
            c.queryProductDetailsAsync(QueryProductDetailsParams.newBuilder().setProductList(items).build(),
                (result, details) -> {
                    if (result.getResponseCode() != BillingClient.BillingResponseCode.OK || details == null) return;
                    JSONObject planPrices = new JSONObject();
                    Map<String, String> found = new HashMap<>();
                    List<ProductDetails> list = details.getProductDetailsList();
                    if (list != null) {
                        synchronized (BillingBridge.this) {
                            for (ProductDetails item : list) {
                                String price = displayPrice(item);
                                if (price.isEmpty()) continue;
                                found.put(item.getProductId(), price);
                                String plan = productToPlan.get(item.getProductId());
                                if (plan != null) {
                                    try { planPrices.put(plan, price); } catch (JSONException ignored) { }
                                }
                            }
                            prices.putAll(found);
                        }
                    }
                    page.run("if(typeof window.echoBillingOnPrices==='function')window.echoBillingOnPrices(" + planPrices + ");");
                });
        }, () -> { });
    }

    private static String displayPrice(ProductDetails item) {
        List<ProductDetails.SubscriptionOfferDetails> offers = item.getSubscriptionOfferDetails();
        if (offers == null || offers.isEmpty()) return "";
        for (ProductDetails.SubscriptionOfferDetails offer : offers) {
            if (offer == null || offer.getPricingPhases() == null) continue;
            List<ProductDetails.PricingPhase> phases = offer.getPricingPhases().getPricingPhaseList();
            if (phases == null || phases.isEmpty()) continue;
            String fallback = "";
            for (ProductDetails.PricingPhase phase : phases) {
                if (phase == null) continue;
                String price = phase.getFormattedPrice();
                if (price == null || price.isEmpty()) continue;
                if (fallback.isEmpty()) fallback = price;
                if (phase.getPriceAmountMicros() > 0) return price;
            }
            if (!fallback.isEmpty()) return fallback;
        }
        return "";
    }

    private static String offerToken(ProductDetails item) {
        List<ProductDetails.SubscriptionOfferDetails> offers = item.getSubscriptionOfferDetails();
        if (offers == null) return "";
        for (ProductDetails.SubscriptionOfferDetails offer : offers) {
            if (offer == null) continue;
            String token = offer.getOfferToken();
            if (token != null && !token.isEmpty()) return token;
        }
        return "";
    }

    private static String firstProductId(Purchase purchase) {
        List<Purchase.Product> items = purchase.getProductsList();
        if (items != null && !items.isEmpty() && items.get(0) != null) {
            String id = items.get(0).getProductId();
            if (id != null) return id;
        }
        List<String> ids = purchase.getProducts();
        return ids != null && !ids.isEmpty() && ids.get(0) != null ? ids.get(0) : "";
    }

    private static String friendlyMessage(BillingResult result) {
        int code = result == null ? BillingClient.BillingResponseCode.ERROR : result.getResponseCode();
        switch (code) {
            case BillingClient.BillingResponseCode.NETWORK_ERROR:
                return "Check your internet connection and try again.";
            case BillingClient.BillingResponseCode.USER_CANCELED:
                return "Purchase cancelled. No money was taken.";
            case BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED:
                return "You already have this subscription in Google Play. Tap Restore purchases.";
            case BillingClient.BillingResponseCode.ITEM_UNAVAILABLE:
                return "This plan is not for sale in Google Play yet.";
            case BillingClient.BillingResponseCode.FEATURE_NOT_SUPPORTED:
                return "This version of Google Play does not support subscriptions.";
            case BillingClient.BillingResponseCode.SERVICE_TIMEOUT:
            case BillingClient.BillingResponseCode.SERVICE_UNAVAILABLE:
            case BillingClient.BillingResponseCode.SERVICE_DISCONNECTED:
            case BillingClient.BillingResponseCode.BILLING_UNAVAILABLE:
                return "Google Play is not available on this phone right now.";
            default:
                return "Google Play could not complete this. Please try again.";
        }
    }

    /* ----------------------------------- Callbacks ----------------------------------- */

    private void emitPurchase(String status, String planKey, String productId, String purchaseToken, String message) {
        try {
            JSONObject out = new JSONObject();
            out.put("status", status == null ? "error" : status);
            out.put("plan_key", planKey == null ? "" : planKey);
            out.put("product_id", productId == null ? "" : productId);
            out.put("purchase_token", purchaseToken == null ? "" : purchaseToken);
            out.put("message", message == null ? "" : message);
            page.run("if(typeof window.echoBillingOnPurchase==='function')window.echoBillingOnPurchase(" + out + ");");
        } catch (JSONException ignored) { }
    }

    private void emitRestore(String status, JSONArray purchases, String message) {
        try {
            JSONObject out = new JSONObject();
            out.put("status", status == null ? "error" : status);
            out.put("purchases", purchases == null ? new JSONArray() : purchases);
            out.put("message", message == null ? "" : message);
            page.run("if(typeof window.echoBillingOnRestore==='function')window.echoBillingOnRestore(" + out + ");");
        } catch (JSONException ignored) { }
    }
}
