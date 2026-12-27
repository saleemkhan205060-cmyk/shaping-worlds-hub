# VIP Coins — Google Play Billing implementation

Status: dormant integration groundwork on a feature branch. This is NOT production-ready or end-to-end tested. VIP Coins and purchases remain OFF.

## Non-negotiable safety gates
- Keep `coin_settings.enabled = false`.
- Keep `coin_settings.purchases_enabled = false`; the existing database constraint requires this to remain false.
- Native `PURCHASES_ENABLED` remains false.
- Never grant coins from a client callback or an unverified purchase token.
- Do not deploy migrations/functions, merge to `main`, publish an Android build, or activate products without separate explicit approval.

## Implemented on this branch
- Google Play Billing Library dependency and Capacitor plugin registration.
- Native product metadata lookup.
- Dormant BillingFlow implementation with a SHA-256 account binding value; native purchase switch remains hard-disabled.
- TypeScript bridge obtains the signed-in Supabase user, calls the native plugin, validates the returned product, and forwards the token to the authenticated server verification function.
- Server verification foundation checks Google purchase state, package, product, quantity and obfuscated account ID.
- Purchase ledger migration stores only a SHA-256 token fingerprint and uses a database transaction to prevent duplicate credits.
- Branch CI workflow added for web bundle and Android debug build validation.

## Still required before any real purchase test
- Confirm the Google Play Developer API response schema against a real license-test purchase and validate the quantity field.
- Implement durable consume retry processing and recovery for verified-but-not-consumed purchases.
- Implement Real-time Developer Notifications (RTDN), refund/revocation verification, and a balanced reversal ledger.
- Add automated tests for invalid, pending, duplicate, concurrent, wrong-account, API-outage, consume-retry and refund scenarios.
- Run and review successful CI, Android build, database migration checks, and end-to-end internal-track tests.
- Configure Play Console products, license testers, Developer API, service account and server secrets.

## External setup
- Confirm package name: `app.lovable.vip_life.twa`.
- Create one-time in-app products and provide their exact product IDs and coin quantities.
- Enable Google Play Android Developer API for the linked Cloud project.
- Create a dedicated least-privilege service account and store its JSON only as a server-side secret.
- Configure `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` and `GOOGLE_PLAY_PACKAGE_NAME` in the server runtime.
- Test only via an internal testing track and license tester accounts.

## Acceptance tests before activation
- Invalid, expired, canceled, pending, wrong-package, wrong-product and wrong-account tokens grant zero coins.
- Repeated or concurrent submission of one token credits exactly once.
- Google API outage grants nothing and provides a safe retry path.
- Successful purchase is consumed server-side and can be repurchased.
- Refund/revocation is reconciled without negative balances or duplicate reversals.
- Purchases stay OFF until separate explicit approval.
