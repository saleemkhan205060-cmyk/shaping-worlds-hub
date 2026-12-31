-- Immutable, idempotent Google Play refund/revocation reversal ledger.
-- This routine is intentionally admin-confirmed: RTDN only creates a review item.
-- A trusted operator must independently confirm the void/refund in Play Console
-- before calling the service-role-only RPC with their authenticated admin ID.
--
-- Reversals debit only the purchased bucket. If those coins were already spent,
-- the unrecovered amount is recorded as a deficit; balances never go negative.
-- Creator Reward points already earned from gifts are flagged for separate review.

CREATE TABLE public.coin_play_refund_reversals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id uuid NOT NULL UNIQUE REFERENCES public.coin_play_purchases(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  pubsub_message_id text NOT NULL UNIQUE,
  coins_due bigint NOT NULL CHECK (coins_due > 0),
  coins_reversed bigint NOT NULL CHECK (coins_reversed >= 0 AND coins_reversed <= coins_due),
  coins_deficit bigint NOT NULL CHECK (coins_deficit = coins_due - coins_reversed),
  transaction_id uuid REFERENCES public.coin_transactions(id) ON DELETE CASCADE,
  creator_rewards_review_required boolean NOT NULL DEFAULT false,
  confirmed_by uuid NOT NULL,
  confirmed_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((coins_reversed = 0 AND transaction_id IS NULL) OR (coins_reversed > 0 AND transaction_id IS NOT NULL))
);

CREATE INDEX coin_play_refund_reversals_user_idx
  ON public.coin_play_refund_reversals (user_id, confirmed_at DESC);

ALTER TABLE public.coin_play_refund_reversals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.coin_play_refund_reversals FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.coin_play_refund_reversals TO authenticated, service_role;
CREATE POLICY "Admins read Google Play refund reversals"
  ON public.coin_play_refund_reversals FOR SELECT TO authenticated
  USING ((SELECT private.is_admin()));

CREATE FUNCTION public.coin_play_refund_reversals_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Google Play refund reversal records cannot be changed or deleted'
    USING ERRCODE = 'check_violation';
END $$;
REVOKE ALL ON FUNCTION public.coin_play_refund_reversals_immutable()
  FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER coin_play_refund_reversals_immutable
  BEFORE UPDATE OR DELETE ON public.coin_play_refund_reversals
  FOR EACH ROW EXECUTE FUNCTION public.coin_play_refund_reversals_immutable();

CREATE OR REPLACE FUNCTION public.coin_play_apply_confirmed_refund(
  _purchase_token_hash text,
  _pubsub_message_id text,
  _confirmed_by uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_event public.coin_play_rtdn_events;
  v_purchase public.coin_play_purchases;
  v_wallet public.coin_wallets;
  v_due bigint;
  v_reversed bigint;
  v_deficit bigint;
  v_tx public.coin_transactions;
  v_reversal public.coin_play_refund_reversals;
  v_creator_rewards_review boolean;
BEGIN
  IF _purchase_token_hash IS NULL OR _purchase_token_hash !~ '^[a-f0-9]{64}$'
     OR _pubsub_message_id IS NULL OR length(btrim(_pubsub_message_id)) NOT BETWEEN 1 AND 200
     OR _confirmed_by IS NULL OR NOT private.has_role(_confirmed_by, 'admin') THEN
    RAISE EXCEPTION 'A valid purchase, notification, and admin confirmation are required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_event
  FROM public.coin_play_rtdn_events
  WHERE pubsub_message_id = _pubsub_message_id
    AND notification_kind = 'voided_purchase'
    AND purchase_token_hash = _purchase_token_hash
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No matching Google Play voided-purchase notification exists'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_purchase
  FROM public.coin_play_purchases
  WHERE purchase_token_hash = _purchase_token_hash
  FOR UPDATE;
  IF NOT FOUND THEN
    UPDATE public.coin_play_rtdn_events
      SET processing_state = 'review_required', processed_at = now()
      WHERE id = v_event.id;
    RETURN jsonb_build_object('status', 'purchase_not_found', 'review_required', true);
  END IF;
  IF v_purchase.product_id IS DISTINCT FROM v_event.product_id THEN
    RAISE EXCEPTION 'Notification product does not match the purchase ledger'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_reversal
  FROM public.coin_play_refund_reversals
  WHERE purchase_id = v_purchase.id;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'status', 'already_reversed',
      'coins_reversed', v_reversal.coins_reversed,
      'coins_deficit', v_reversal.coins_deficit,
      'creator_rewards_review_required', v_reversal.creator_rewards_review_required
    );
  END IF;

  IF v_purchase.status <> 'credited' THEN
    RAISE EXCEPTION 'Purchase is not in a reversible credited state'
      USING ERRCODE = 'check_violation';
  END IF;

  v_due := v_purchase.coins_credited;
  INSERT INTO public.coin_wallets (user_id) VALUES (v_purchase.user_id)
    ON CONFLICT (user_id) DO NOTHING;
  SELECT * INTO v_wallet
  FROM public.coin_wallets
  WHERE user_id = v_purchase.user_id
  FOR UPDATE;

  v_reversed := LEAST(v_wallet.purchased_balance, v_due);
  v_deficit := v_due - v_reversed;

  -- coin_gifts stores total cost but does not split free vs purchased funding.
  -- Conservatively flag any sender with a gift for Creator Rewards review.
  SELECT EXISTS (
    SELECT 1 FROM public.coin_gifts
    WHERE sender_id = v_purchase.user_id
  ) INTO v_creator_rewards_review;

  IF v_reversed > 0 THEN
    INSERT INTO public.coin_transactions (
      user_id, amount, balance_after, free_balance_after, purchased_balance_after,
      kind, reason, reference, created_by
    ) VALUES (
      v_purchase.user_id,
      -v_reversed,
      v_wallet.balance - v_reversed,
      v_wallet.free_balance,
      v_wallet.purchased_balance - v_reversed,
      'admin_adjustment',
      'Google Play refund/revocation reversal',
      'google-play-refund:' || v_purchase.purchase_token_hash,
      _confirmed_by
    ) RETURNING * INTO v_tx;

    UPDATE public.coin_wallets SET
      balance = v_tx.balance_after,
      purchased_balance = v_tx.purchased_balance_after,
      updated_at = now()
    WHERE user_id = v_purchase.user_id;
  END IF;

  INSERT INTO public.coin_play_refund_reversals (
    purchase_id, user_id, pubsub_message_id, coins_due, coins_reversed,
    coins_deficit, transaction_id, creator_rewards_review_required, confirmed_by
  ) VALUES (
    v_purchase.id, v_purchase.user_id, _pubsub_message_id, v_due, v_reversed,
    v_deficit, v_tx.id, v_creator_rewards_review, _confirmed_by
  ) RETURNING * INTO v_reversal;

  UPDATE public.coin_play_purchases SET
    status = 'revoked',
    refund_review_state = CASE WHEN v_deficit = 0 AND NOT v_creator_rewards_review
      THEN 'resolved' ELSE 'manual_review' END,
    updated_at = now()
  WHERE id = v_purchase.id;

  UPDATE public.coin_play_rtdn_events SET
    processing_state = CASE WHEN v_deficit = 0 AND NOT v_creator_rewards_review
      THEN 'processed' ELSE 'review_required' END,
    processed_at = now()
  WHERE id = v_event.id;

  RETURN jsonb_build_object(
    'status', 'reversed',
    'coins_due', v_due,
    'coins_reversed', v_reversed,
    'coins_deficit', v_deficit,
    'creator_rewards_review_required', v_creator_rewards_review,
    'balance_after', v_wallet.balance - v_reversed
  );
END $$;

REVOKE ALL ON FUNCTION public.coin_play_apply_confirmed_refund(text, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.coin_play_apply_confirmed_refund(text, text, uuid)
  TO service_role;

COMMENT ON TABLE public.coin_play_refund_reversals IS
  'Append-only audit of admin-confirmed Google Play void/refund reversals; spent coin deficits and Creator Reward review are explicit.';
