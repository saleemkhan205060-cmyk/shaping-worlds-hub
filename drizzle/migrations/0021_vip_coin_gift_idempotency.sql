-- Make gift sends idempotent for each sender and request.
-- A repeated network submission with the same request ID returns the original gift
-- instead of charging the sender again. Existing gift rows remain unchanged.
ALTER TABLE public.coin_gifts
  ADD COLUMN request_id uuid;

CREATE UNIQUE INDEX coin_gifts_sender_request_uidx
  ON public.coin_gifts (sender_id, request_id)
  WHERE request_id IS NOT NULL;

COMMENT ON COLUMN public.coin_gifts.request_id IS
  'Client-generated idempotency key for a single gift-send attempt.';

-- New clients use this routine with a stable request ID. Keep the legacy
-- two-argument routine available temporarily for already-published app versions.
CREATE FUNCTION public.coin_send_gift_once(_recipient uuid, _item uuid, _request_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_item public.coin_spend_items;
  v_tx public.coin_transactions;
  v_gift uuid;
  v_existing public.coin_gifts;
  v_balance bigint;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF _request_id IS NULL THEN
    RAISE EXCEPTION 'A gift request ID is required' USING ERRCODE = 'check_violation';
  END IF;

  -- Serialize retries of the same logical request, including simultaneous taps.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_uid::text || ':' || _request_id::text, 0)
  );

  SELECT * INTO v_existing
  FROM public.coin_gifts g
  WHERE g.sender_id = v_uid AND g.request_id = _request_id;

  IF FOUND THEN
    IF v_existing.recipient_id IS DISTINCT FROM _recipient OR v_existing.spend_item_id IS DISTINCT FROM _item THEN
      RAISE EXCEPTION 'This gift request ID was already used for a different gift' USING ERRCODE = 'check_violation';
    END IF;
    SELECT w.balance INTO v_balance
    FROM public.coin_wallets w
    WHERE w.user_id = v_uid;
    RETURN jsonb_build_object(
      'gift_id', v_existing.id,
      'balance', COALESCE(v_balance, 0),
      'duplicate', true
    );
  END IF;

  IF NOT private.coin_active_for(v_uid) THEN
    RAISE EXCEPTION 'VIP Coins are switched off' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT private.coin_member_ok(v_uid) THEN
    RAISE EXCEPTION 'This account cannot send gifts' USING ERRCODE = 'check_violation';
  END IF;
  IF _recipient IS NULL OR _recipient = v_uid THEN
    RAISE EXCEPTION 'Choose another member to send a gift to' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT private.coin_member_ok(_recipient) THEN
    RAISE EXCEPTION 'This member cannot receive gifts' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.user_blocks b
    WHERE (b.blocker_id = v_uid AND b.blocked_id = _recipient)
       OR (b.blocker_id = _recipient AND b.blocked_id = v_uid)
  ) THEN
    RAISE EXCEPTION 'You cannot send a gift to this member' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_item
  FROM public.coin_spend_items i
  WHERE i.id = _item AND i.enabled AND i.category = 'gift';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This gift is not available' USING ERRCODE = 'check_violation';
  END IF;

  v_tx := private.coin_apply(v_uid, -v_item.cost, 'spend', 'Gift: ' || v_item.name, NULL, v_uid);
  INSERT INTO public.coin_gifts (
    sender_id, recipient_id, spend_item_id, item_name, icon, cost, transaction_id, request_id
  )
  VALUES (
    v_uid, _recipient, v_item.id, v_item.name, v_item.icon, v_item.cost, v_tx.id, _request_id
  )
  RETURNING id INTO v_gift;

  RETURN jsonb_build_object(
    'gift_id', v_gift,
    'balance', v_tx.balance_after,
    'duplicate', false
  );
END $$;

REVOKE ALL ON FUNCTION public.coin_send_gift_once(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coin_send_gift_once(uuid, uuid, uuid) TO authenticated;
