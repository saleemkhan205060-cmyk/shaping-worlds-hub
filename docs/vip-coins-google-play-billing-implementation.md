# VIP Coins — Google Play Billing implementation

Status: read-only native BillingClient foundation staged on this feature branch. This does not enable VIP Coins or purchases.

## Non-negotiable safety gates
- Keep `coin_settings.enabled = false`.
- Keep `coin_settings.purchases_enabled = false`; the existing database constraint requires this to remain false.
- Do not grant coins from a client callback or an unverified purchase token.
- Do not deploy migrations/functions, merge to `main`, publish an Android build, or activate products as part of this work.

## Implemented on this branch
- Added Google Play Billing Library 9.2.1 dependency to Android.
- Added native Capacitor plugin for read-only one-time product metadata lookup.
- Registered the plugin in MainActivity.
- Added a TypeScript wrapper for product lookup.
- Purchase launch remains hard-disabled in native and web code; no purchase callback grants coins.

## Required architecture
1. Android app uses Google Play Billing Library 9.2.1 (the current version shown in Google's integration guide at the time of this implementation).
2. App sends the purchase token to an authenticated server endpoint together with the product ID; it never sends a coin amount.
3. Server derives the member from the verified Supabase access token, loads the product/coin amount from the server-side catalogue, and calls Google Play Developer API `purchases.productsv2.getproductpurchasev2`.
4. Server grants only when package name, product ID, purchase state, account association, and eligibility all match. PENDING purchases are never credited.
5. A unique purchase-token ledger and one database transaction must prevent duplicate credit and atomically record the purchase, wallet credit, transaction, and audit event.
6. For consumable coin packs, the secure backend consumes the purchase through Google Play Developer API after the grant is durably committed. Retries must be idempotent.
7. Reconcile refunds/revocations and support purchase restore/status checks.

## Setup required before end-to-end testing
- Confirm Google Play Console app package is `app.lovable.vip_life.twa`.
- Create and approve one-time in-app products; record exact product IDs and coin quantities.
- Enable Google Play Android Developer API for the Google Cloud project linked to the Play Console developer account.
- Create a dedicated service account, grant the minimum Play Console permissions needed to view purchase data and manage orders, and store its JSON only as a server-side secret (never in Git or the Android app).
- Configure the service account secret in the server environment and verify that the deployment platform supports the chosen endpoint.
- Add license testers and test only through an internal testing track.

## Current repository constraints
- `coin_settings.purchases_enabled` is constrained to `false` in the existing migration.
- `private.coin_apply()` rejects every `purchase` transaction.
- No BillingClient SDK, purchase-token ledger, Developer API verification, or consume flow was present in the audited main branch.
- The existing Android app is a Capacitor WebView shell; native BillingClient access therefore needs a Capacitor plugin/bridge, not a browser-only implementation.

## Acceptance tests before any activation
- Invalid, expired, canceled, pending, wrong-package, wrong-product, and wrong-account tokens grant zero coins.
- Same purchase token submitted repeatedly grants once only.
- Two simultaneous requests for the same token grant once only.
- Google API outage causes no credit and a safe retry path.
- Successful purchase is consumed server-side and can be repurchased.
- Refund/revocation is reconciled without allowing negative balances or duplicate reversals.
- VIP Coins and purchases remain disabled until a separate explicit approval.
