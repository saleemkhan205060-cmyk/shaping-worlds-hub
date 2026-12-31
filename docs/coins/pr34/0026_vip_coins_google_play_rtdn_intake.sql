-- Durable, idempotent Google Play RTDN/voided-purchase intake.
-- Financial reversal is deliberately a separate reviewed operation.
ALTER TABLE public.coin_play_purchases
  ADD COLUMN IF NOT EXISTS refund_review_state text NOT NULL DEFAULT 'clear'
  CHECK (refund_review_state IN ('clear','manual_review','resolved'));

CREATE TABLE public.coin_play_rtdn_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pubsub_message_id text NOT NULL UNIQUE,
  notification_kind text NOT NULL CHECK (notification_kind IN ('one_time_product','voided_purchase')),
  notification_type integer,
  purchase_token_hash text CHECK (purchase_token_hash IS NULL OR purchase_token_hash ~ '^[a-f0-9]{64}$'),
  product_id text,
  event_time_millis bigint,
  processing_state text NOT NULL DEFAULT 'received'
    CHECK (processing_state IN ('received','review_required','processed','ignored')),
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);
CREATE INDEX coin_play_rtdn_review_idx
  ON public.coin_play_rtdn_events (processing_state, received_at DESC);

ALTER TABLE public.coin_play_rtdn_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.coin_play_rtdn_events FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON public.coin_play_rtdn_events TO service_role;
REVOKE ALL ON public.coin_play_purchases FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON public.coin_play_purchases TO service_role;

COMMENT ON TABLE public.coin_play_rtdn_events IS
  'Idempotent Google Play notification intake. Voids/refunds are flagged for reviewed ledger reconciliation; wallet balances are never directly changed by webhook.';
COMMENT ON COLUMN public.coin_play_purchases.refund_review_state IS
  'Manual review required after a Google Play cancellation/void notification; no automatic wallet debit is performed.';
