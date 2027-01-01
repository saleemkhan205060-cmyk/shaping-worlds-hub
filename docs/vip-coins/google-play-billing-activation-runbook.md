# VIP Coins Google Play Billing — owner activation runbook

> Keep purchases disabled until every preflight item below is verified. Do not merge this branch, apply production migrations, publish an app release, or enable purchases as part of this setup.

## 1. Google Play Console

1. Open VIP Life → Monetize with Play → Products → One-time products.
2. Create each product ID to exactly match the corresponding enabled row in VIP Coins → Packages → Play product ID.
3. Keep the products inactive/unavailable to production users until the internal test is approved.
4. Add a license tester account and ensure the account is enrolled in the internal testing track.
5. In Play Console → Setup → API access, link the Google Cloud project and grant the dedicated service account the required Android Publisher access, including **View financial reports** for the Voided Purchases API. Confirm the service account can read product purchase state, consume purchases, and inspect voided purchases.
6. Do not paste the service-account JSON key into GitHub, source files, issues, or chat.

## 2. Server secrets (Lovable project)

Both billing handlers run on the VIP Life app's own server, which is hosted by Lovable and serves `viplifes.com`. There is no separate Cloudflare Worker to deploy or configure, and Wrangler is not used.

The server reaches the database with the access Lovable Cloud already provides to it. Do **not** look for, enter, or copy a database address or an elevated database key anywhere: that key cannot be read on Lovable Cloud, and the handlers never take one from outside.

Add these five secrets in the Lovable project under Project Settings → Secrets. The preview has a new secret straight away; the published app gets it at the next publish.

- `GOOGLE_PLAY_PACKAGE_NAME`
- `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`
- `VIP_PLAY_TOKEN_ENCRYPTION_KEY`
- `GOOGLE_PUBSUB_OIDC_AUDIENCE`
- `GOOGLE_PUBSUB_SERVICE_ACCOUNT_EMAIL`

Values:
- `GOOGLE_PLAY_PACKAGE_NAME`: `app.lovable.vip_life.twa`
- `GOOGLE_PUBSUB_OIDC_AUDIENCE`: `https://viplifes.com/api/public/google-play/rtdn`
- `GOOGLE_PUBSUB_SERVICE_ACCOUNT_EMAIL`: the dedicated service account used by Pub/Sub push authentication.
- `VIP_PLAY_TOKEN_ENCRYPTION_KEY`: a random value generated and stored by the Lovable project itself (already saved; it cannot be viewed or copied, so there is nothing to back up by hand). A 64-character hexadecimal key is also accepted. Never replace or delete it once purchases exist; losing it prevents decryption of stored retry/refund tokens.
- `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`: the dedicated Google Play API service-account JSON key. Do not commit it.

Never print secret values in logs or chat. Until all of a handler's secrets are present it refuses every call: the notification address answers "Not configured" and the retry does no Google work.

## 3. Google Pub/Sub RTDN

Create a topic, for example `vip-life-google-play-rtdn`, in the same Google Cloud project linked to Play Console. Then create an authenticated push subscription:

```sh
gcloud pubsub topics create vip-life-google-play-rtdn

gcloud pubsub subscriptions create vip-life-google-play-rtdn-push \
  --topic=vip-life-google-play-rtdn \
  --push-endpoint=https://viplifes.com/api/public/google-play/rtdn \
  --push-auth-service-account=PUBSUB_PUSH_SERVICE_ACCOUNT_EMAIL \
  --push-auth-token-audience=https://viplifes.com/api/public/google-play/rtdn \
  --ack-deadline=30 \
  --min-retry-delay=10s \
  --max-retry-delay=600s
```

Replace `PUBSUB_PUSH_SERVICE_ACCOUNT_EMAIL` with the dedicated service account email, and set the identical value in `GOOGLE_PUBSUB_SERVICE_ACCOUNT_EMAIL`. Grant the Pub/Sub service agent the Google-documented permission to mint OIDC tokens for that service account. Configure the Google Play RTDN integration to publish to this topic.

The endpoint and the audience must be this exact address. The earlier address `https://viplifes.com/api/google-play/rtdn` no longer exists.

## 3a. Consume retry schedule

Purchases that were credited but not yet consumed are retried at `POST https://viplifes.com/api/public/vip-coins/consume-retry`. That address refuses any call that does not carry the server's own scheduling credential, handles at most 10 purchases per call, claims each purchase before working on it so two calls never process the same one, and records the consumed state only through the database routine `coin_play_mark_consumed`. It answers with counts only, including `remaining`, the number of purchases still waiting.

The schedule itself is **not set up yet** and is a separate, explicitly approved activation step, because it adds a scheduling credential and a scheduled job to the live database:

- The job calls the address above from the database. It is set up from the Lovable project, not written by hand.
- It runs only while purchases are waiting: it is switched on when a purchase is left unconsumed and switched off when `remaining` reaches zero. A permanent every-five-minutes job (288 runs a day) would keep the database awake and raise Lovable Cloud costs for no benefit.
- Until the schedule exists, a purchase that was not consumed is retried only by the member's own app (the signed-in consume retry), exactly as today.

## 4. Database preflight — disposable project only

Migrations 0023–0027 are staged in this branch. Before any production migration:
- Apply the complete ordered migration chain to a disposable Supabase project matching the production schema.
- Confirm all prerequisites exist, including the existing `coin_gifts` sender ledger. Because that table does not split free-funded and purchased-funded gifts, any prior gift by the refunded buyer is conservatively flagged for Creator Rewards manual review.
- Verify that purchase activation remains false.
- Test duplicate purchase tokens, account mismatch, purchase credit idempotency, consume retry, RTDN duplicate delivery, full refund reversal, partial spent-coin deficit, duplicate refund event, and non-admin rejection.
- Verify the reversal only debits `purchased_balance`; `free_balance` is unchanged.
- Verify admin read policies and service-role-only reversal RPC execution.
- Capture the SQL test output and migration version before considering production.

Do not run these migrations against production as a substitute for disposable-project validation.

## 5. Internal test sequence

1. Confirm the production purchase gate is still OFF.
2. Publish the reviewed app from Lovable, set up the consume retry schedule (section 3a), and verify it runs while a test purchase is waiting and stops once none are left.
3. Send a Pub/Sub test message with valid OIDC push authentication and confirm the endpoint returns 204 and stores one event.
4. Enroll the license tester in the internal track and install the internal build.
5. Only after owner approval, enable the database purchase gate in a controlled test environment and test one low-value product.
6. Confirm exactly one purchased-balance credit, successful consume, restart recovery, and duplicate-token rejection.
7. Test a refund/void using the Play Console test process; verify the Play Refunds admin tab queues it and only a Google-confirmed void can reverse purchased coins.
8. Recheck the wallet ledger, refund reversal audit row, and Creator Rewards review flag.
9. Test a quantity-based partial refund separately. The automatic reversal path deliberately blocks partial-quantity refunds; reconcile the exact refunded quantity and associated Creator Rewards impact manually before making any adjustment.

## Current safeguards

- Native purchase activation remains OFF.
- Database purchase activation remains OFF.
- RTDN only queues review; it never changes wallet balances.
- Refund reversal requires admin authentication and a fresh Google Play Voided Purchases API confirmation.
- Both billing handlers run on the app's own server and are refused until their secrets exist; no database key is ever entered by hand.
- No production database migration, secret, schedule, Pub/Sub resource, merge, or release is performed by this runbook.
