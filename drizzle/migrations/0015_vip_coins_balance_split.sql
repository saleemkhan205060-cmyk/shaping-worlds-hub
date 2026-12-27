-- ============ Separate free and purchased VIP Coins ============

-- All existing credits were non-purchase credits: purchase credits have always
-- been rejected by private.coin_apply. Preserve every existing balance as free.
ALTER TABLE public.coin_wallets
  ADD COLUMN free_balance bigint NOT NULL DEFAULT 0 CHECK (free_balance >= 0),
  ADD COLUMN purchased_balance bigint NOT NULL DEFAULT 0 CHECK (purchased_balance >= 0);

UPDATE public.coin_wallets SET free_balance = balance, purchased_balance = 0;

ALTER TABLE public.coin_wallets
  ADD CONSTRAINT coin_wallets_balance_split_check
  CHECK (balance = free_balance + purchased_balance);

-- Keep an immutable snapshot of both buckets on every ledger entry.
ALTER TABLE public.coin_transactions
  ADD COLUMN free_balance_after bigint NOT NULL DEFAULT 0 CHECK (free_balance_after >= 0),
  ADD COLUMN purchased_balance_after bigint NOT NULL DEFAULT 0 CHECK (purchased_balance_after >= 0);

-- Existing purchases were impossible, so historical balances are entirely free.
DROP TRIGGER coin_transactions_immutable ON public.coin_transactions;
UPDATE public.coin_transactions
SET free_balance_after = balance_after, purchased_balance_after = 0;
CREATE TRIGGER coin_transactions_immutable BEFORE UPDATE OR DELETE ON public.coin_transactions
  FOR EACH ROW EXECUTE FUNCTION public.coin_transactions_immutable();

ALTER TABLE public.coin_transactions
  ADD CONSTRAINT coin_transactions_balance_split_check
  CHECK (balance_after = free_balance_after + purchased_balance_after);

-- Every non-purchase credit is free. Spending consumes free Coins first, then
-- purchased Coins. Purchase credits remain explicitly disabled until Billing
-- verification and refund handling are implemented.
CREATE OR REPLACE FUNCTION private.coin_apply(
  _user_id uuid, _amount bigint, _kind text, _reason text, _reference text, _actor uuid
) RETURNS public.coin_transactions
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_balance bigint;
  v_free bigint;
  v_purchased bigint;
  v_new_free bigint;
  v_new_purchased bigint;
  v_spend bigint;
  v_tx public.coin_transactions;
BEGIN
  IF _user_id IS NULL OR _amount IS NULL OR _amount = 0 THEN
    RAISE EXCEPTION 'A member and a non-zero amount are required' USING ERRCODE = 'check_violation';
  END IF;
  IF _reason IS NULL OR btrim(_reason) = '' THEN
    RAISE EXCEPTION 'A reason is required' USING ERRCODE = 'check_violation';
  END IF;
  IF _kind <> 'admin_adjustment' AND NOT private.coin_active_for(_user_id) THEN
    RAISE EXCEPTION 'VIP Coins are switched off' USING ERRCODE = 'check_violation';
  END IF;
  IF _kind = 'purchase' THEN
    RAISE EXCEPTION 'Coin purchases are disabled' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = _user_id) THEN
    RAISE EXCEPTION 'Member not found' USING ERRCODE = 'foreign_key_violation';
  END IF;

  INSERT INTO public.coin_wallets (user_id) VALUES (_user_id) ON CONFLICT (user_id) DO NOTHING;
  SELECT w.balance, w.free_balance, w.purchased_balance
    INTO v_balance, v_free, v_purchased
  FROM public.coin_wallets w WHERE w.user_id = _user_id FOR UPDATE;

  IF v_balance + _amount < 0 THEN
    RAISE EXCEPTION 'Not enough coins: balance is %', v_balance USING ERRCODE = 'check_violation';
  END IF;

  IF _amount > 0 THEN
    v_new_free := v_free + _amount;
    v_new_purchased := v_purchased;
  ELSE
    v_spend := -_amount;
    v_new_free := v_free - LEAST(v_free, v_spend);
    v_new_purchased := v_purchased - (v_spend - LEAST(v_free, v_spend));
  END IF;

  INSERT INTO public.coin_transactions (
    user_id, amount, balance_after, free_balance_after, purchased_balance_after,
    kind, reason, reference, created_by
  )
  VALUES (
    _user_id, _amount, v_new_free + v_new_purchased, v_new_free, v_new_purchased,
    _kind, btrim(_reason), _reference, _actor
  )
  RETURNING * INTO v_tx;

  UPDATE public.coin_wallets w SET
    balance = v_new_free + v_new_purchased,
    free_balance = v_new_free,
    purchased_balance = v_new_purchased,
    lifetime_earned = w.lifetime_earned + GREATEST(_amount, 0),
    lifetime_spent = w.lifetime_spent + GREATEST(-_amount, 0),
    updated_at = now()
  WHERE w.user_id = _user_id;

  RETURN v_tx;
END $$;
REVOKE ALL ON FUNCTION private.coin_apply(uuid, bigint, text, text, text, uuid) FROM PUBLIC, anon, authenticated;

-- Keep the existing overview behavior and add the two authoritative buckets.
ALTER FUNCTION public.coin_member_overview() RENAME TO coin_member_overview_legacy;
REVOKE ALL ON FUNCTION public.coin_member_overview_legacy() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.coin_member_overview() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_result jsonb;
  v_free bigint;
  v_purchased bigint;
BEGIN
  v_result := public.coin_member_overview_legacy();
  IF COALESCE((v_result ->> 'active')::boolean, false) IS NOT TRUE THEN
    RETURN v_result;
  END IF;

  SELECT w.free_balance, w.purchased_balance
    INTO v_free, v_purchased
  FROM public.coin_wallets w
  WHERE w.user_id = auth.uid();

  RETURN v_result || jsonb_build_object(
    'free_balance', COALESCE(v_free, 0),
    'purchased_balance', COALESCE(v_purchased, 0)
  );
END $$;
REVOKE ALL ON FUNCTION public.coin_member_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coin_member_overview() TO authenticated;
