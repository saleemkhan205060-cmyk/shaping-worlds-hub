# VIP Coins Google Play Billing — owner activation runbook

> Keep purchases disabled until every preflight item below is verified. This runbook does not authorize production migrations, secret configuration, scheduler activation, app publishing, or purchase activation.

## 1. Google Play Console

1. Open VIP Life → Monetize with Play → Products → One-time products.
2. Create each product ID to exactly match the corresponding enabled row in VIP Coins → Packages → Play product ID.
3. Keep the products inactive/unavailable to production users until the internal test is approved.
4. Add a license tester account and ensure the account is enrolled in the internal testing track.
5. In Play Console → Setup → API access, link the Google Cloud project and grant the dedicated service account the required Android Publisher access, including **View financial reports** for the Voided Purchases API. Confirm the service account can read product purchase state, consume purchases, and inspect voided purchases.
6. Do not paste the service-account JSON key into GitHub, source files, issues, or chat.

## 2. Lovable Cloud server secrets

The RTDN and consume-retry handlers now run as server routes in the existing Lovable-hosted application. They use the project's existing server-only admin client; do not create a second Cloudflare Worker billing environment and do not ask the owner to copy the Supabase URL or service-role key.

Add these five billing secrets in the Lovable project's **Settings → Secrets** only after the code review is approved:

| Secret | Value |
| --- | --- |
| `GOOGLE_PLAY_PACKAGE_NAME` | `app.lovable.vip_life.twa` |
| `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` | Dedicated Google Play API service-account JSON |
| `VIP_PLAY_TOKEN_ENCRYPTION_KEY` | Random 32-byte key encoded as 64 hexadecimal characters |
| `GOOGLE_PUBSUB_OIDC_AUDIENCE` | `https://viplifes.com/api/google-play/rtdn` |
| `GOOGLE_PUBSUB_SERVICE_ACCOUNT_EMAIL` | Dedicated Pub/Sub push-authentication service-account email |

Generate the encryption key locally in a trusted terminal with `openssl rand -hex 32`. Back it up in the approved secrets manager; losing it prevents decryption of stored retry/refund tokens.

The server's existing `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are managed by Lovable Cloud and are consumed only by server-side code. Never expose them to the browser or put them in GitHub, this runbook, or chat.

## 3. Google Pub/Sub RTDN

The RTDN route remains `https://viplifes.com/api/google-play/rtdn`; its OIDC audience remains the same. Create a topic in the same Google Cloud project linked to Play Console, then create an authenticated push subscription:

```sh
gcloud pubsub topics create vip-life-google-play-rtdn

gcloud pubsub subscriptions create vip-life-google-play-rtdn-push \
  --topic=vip-life-google-play-rtdn \
  --push-endpoint=https://viplifes.com/api/google-play/rtdn \
  --push-auth-service-account=PUBSUB_PUSH_SERVICE_ACCOUNT_EMAIL \
  --push-auth-token-audience=https://viplifes.com/api/google-play/rtdn \
  --ack-deadline=30 \
  --min-retry-delay=10s \
  --max-retry-delay=600s
```

Replace `PUBSUB_PUSH_SERVICE_ACCOUNT_EMAIL` with the dedicated service account email and set the same value in `GOOGLE_PUBSUB_SERVICE_ACCOUNT_EMAIL`. Grant the Pub/Sub service agent the Google-documented permission to mint OIDC tokens for that service account. Configure the Google Play RTDN integration to publish to this topic.

RTDN verifies Google's signed OIDC token and stores only a purchase-token hash. It only queues/flags review; it never changes wallet balances. A temporary database persistence failure returns a retryable 503.

## 4. Consume-retry scheduler — Lovable setup still required

The server-only endpoint is:

`POST https://viplifes.com/api/public/vip-coins-consume-retry`

It accepts only a Bearer credential matching the server-managed `SUPABASE_SERVICE_ROLE_KEY`. The database scheduler must keep that credential in Supabase Vault and call the endpoint over HTTPS; never put it in SQL source committed to Git, a client app, or logs.

**Do not create a permanent five-minute cron job yet.** Lovable must confirm and configure a queue-aware schedule that starts retry processing when a purchase becomes pending and stops when no eligible pending purchases remain. The project already has the `pg_cron`, `pg_net`, and Vault extensions from its email infrastructure, but no VIP Coins retry schedule is confirmed. Do not add a database migration or weaken RLS to create this schedule.

The retry processor:
- reads only credited purchases with pending consumption, clear refund-review state, and encrypted token material;
- uses a ten-minute compare-and-set lease on `updated_at` to prevent overlapping runs from consuming the same purchase;
- calls Google's consume API and confirms the consumed state if the initial consume response is ambiguous;
- marks success through the existing `coin_play_mark_consumed` routine;
- leaves encrypted token material intact for later refund verification.

## 5. Database preflight — disposable project only

Migrations 0023–0027 are staged in this branch. Before any production migration:
- Apply the complete ordered migration chain to a disposable project matching the production schema.
- Confirm all prerequisites exist, including the existing `coin_gifts` sender ledger. Because that table does not split free-funded and purchased-funded gifts, any prior gift by the refunded buyer is conservatively flagged for Creator Rewards manual review.
- Verify that purchase activation remains false.
- Test duplicate purchase tokens, account mismatch, purchase credit idempotency, consume retry, RTDN duplicate delivery, full refund reversal, partial spent-coin deficit, duplicate refund event, and non-admin rejection.
- Verify the reversal only debits `purchased_balance`; `free_balance` is unchanged.
- Verify admin read policies and service-role-only reversal RPC execution.
- Capture SQL test output and migration version before considering production.

Do not run these migrations against production as a substitute for disposable-project validation. Migration 0028 (account-deletion fix) and 0029 are separate work and are not included in this activation procedure.

## 6. Internal test sequence

1. Confirm the native and database purchase gates are still OFF.
2. Confirm the reviewed application build is deployed to Lovable hosting and the five secrets are configured.
3. Configure the queue-aware database scheduler only after Lovable verifies its start/stop behavior and Vault credential handling.
4. Send a Pub/Sub test message with valid OIDC push authentication and confirm the endpoint returns 204 and stores one event.
5. Enroll the license tester in the internal track and install the internal build.
6. Only after owner approval, enable the database purchase gate in a controlled test environment and test one low-value product.
7. Confirm exactly one purchased-balance credit, successful consume, restart recovery, and duplicate-token rejection.
8. Test a refund/void using the Play Console test process; verify the Play Refunds admin tab queues it and only a Google-confirmed void can reverse purchased coins.
9. Recheck the wallet ledger, refund reversal audit row, and Creator Rewards review flag.
10. Test a quantity-based partial refund separately. The automatic reversal path deliberately blocks partial-quantity refunds; reconcile the exact refunded quantity and associated Creator Rewards impact manually before making any adjustment.

## Current safeguards

- Native purchase activation remains OFF.
- Database purchase activation remains OFF.
- RLS and database permissions are unchanged.
- RTDN never debits wallets.
- Refund reversal requires admin authentication and a fresh Google Play Voided Purchases API confirmation.
- Purchase tokens remain encrypted at rest and are not returned to clients or logs.
- No production migration, secret configuration, Pub/Sub resource, scheduler activation, merge, or release is authorized by this runbook.
