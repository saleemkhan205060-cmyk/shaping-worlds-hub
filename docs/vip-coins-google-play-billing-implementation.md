# VIP Coins — Google Play Billing implementation

Status: **implementation staged on feature branches; not production-ready or end-to-end tested.** As of 2026-12-31, the feature work is in PR #32 and PR #33. Both remain Draft/open and unmerged. Native and database purchase activation remain OFF.

## Non-negotiable safety gates

- Keep `coin_settings.enabled = false`.
- Keep `coin_settings.purchases_enabled = false`; the existing database constraint requires this to remain false.
- Native `PURCHASES_ENABLED` remains false.
- Never grant coins from a client callback or an unverified purchase token.
- Do not merge the feature branches, apply production migrations, publish an Android release, configure production secrets/RTDN, or activate products without separate explicit approval.
- Do not run migrations or destructive database tests against the only live VIP Life Cloud project.

## Implemented on the feature branches

- Google Play Billing Library dependency and Capacitor plugin registration.
- Native product metadata lookup, purchase launch guard, account binding, and owned-purchase recovery.
- Authenticated server verification of Google Play purchase state, package, product, quantity, and obfuscated account ID.
- Atomic, idempotent purchase ledger and purchased-wallet-bucket credit; duplicate/cross-account token reuse is rejected.
- Server-side consume and authenticated retry/recovery without issuing a second coin credit.
- AES-256-GCM encrypted purchase-token storage for scheduled retry and later refund verification; raw tokens are not stored in the database or logged.
- Consume retry on the app's own server (`/api/public/vip-coins/consume-retry`, called on a database schedule that runs only while purchases are waiting; the schedule is set up at activation) with per-purchase claiming and failed-row rotation to avoid a permanently failing batch starving later rows.
- Google Pub/Sub RTDN endpoint with OIDC identity/signature verification and idempotent event intake.
- Admin-only refund review flow; a webhook never debits wallets. Refund reversal requires an admin and independent Google Play Voided Purchases API confirmation.
- Append-only refund reversal audit ledger, purchased-balance-only debit, explicit spent-coin deficit, and Creator Rewards review flag.
- Admin UI for the Play Refunds review queue.
- Contract/snapshot tests and successful GitHub CI Android Debug APK build on commit `446752c884a402dd1a1a9bbe70aa71a0ed887310` (workflow run [53016509861](https://github.com/saleemkhan205060-cmyk/shaping-worlds-hub/actions/runs/53016509861)).

These are code/CI checks, not proof of a live Google Play transaction.

## Still required before production readiness

1. Validate the complete migration chain (0023–0027) against a disposable Supabase project that matches the live schema. Do not substitute the production project.
2. Configure and verify the dedicated Google Play service account, server secrets in the Lovable project, Pub/Sub topic/subscription, OIDC audience, and push identity.
3. Send an authenticated Pub/Sub test message and verify one durable RTDN event is stored.
4. Enroll a license tester in the internal track and validate a real test purchase against Google's actual Productsv2 response.
5. Verify exactly-once credit, correct purchased/free wallet buckets, server-side consumption, retry after API failure, restart recovery, duplicate submission, and wrong-account rejection.
6. Verify a test void/refund through Play Console, the admin review queue, Google Voided Purchases confirmation, idempotent reversal, deficit handling, and Creator Rewards review.
7. Record the test evidence and review the results before considering any activation.

## External setup and operational instructions

See [the owner activation runbook](vip-coins/google-play-billing-activation-runbook.md) for the exact Play Console, server secrets, Pub/Sub, disposable-database, and internal-test checklist.

The production package name is `app.lovable.vip_life.twa`. The runbook contains the required server secret names and RTDN endpoint. Never paste service-account JSON, service-role keys, encryption keys, purchase tokens, or other secrets into GitHub, source files, issues, or chat.

## Current safeguards

- Native purchase activation remains OFF.
- Database purchase activation remains OFF.
- The RTDN endpoint only queues review; it never directly changes wallet balances.
- Refund reversal requires admin authorization and fresh Google Play void verification.
- PR #32 and PR #33 remain unmerged.
- No production database migration, production secret, Pub/Sub resource, app release, or purchase activation has been performed by this implementation work.
