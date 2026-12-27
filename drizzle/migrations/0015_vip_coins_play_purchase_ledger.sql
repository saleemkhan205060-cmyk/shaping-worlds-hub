-- Google Play purchase ledger and atomic wallet fulfilment.
-- This migration is inert by default: both VIP Coins and purchases remain OFF.
-- Apply only after reviewing the complete billing implementation.

ALTER TABLE public.coin_settings
  DROP CONSTRAINT IF EXISTS coin_settings_purchases_enabled_check;
ALTER TABLE public.coin_settings
  ALTER COLUMN purchases_enabled SET DEFAULT false;

CREATE TABLE public.coin_play_purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  package_id uuid NOT NULL REFERENCES public.coin_packages(id) ON DELETE RESTRICT,
  product_id text NOT NULL,
  purchase_token_hash text NOT NULL UNIQUE CHECK (purchase_token_hash ~ '^[a-f0-9]{64}$'),
  order_id text,
  purchase_state text NOT NULL CHECK (purchase_state IN ('verified','consumed','refunded','revoked')),
  coins_credited bigint NOT NULL CHECK (coins_credited > 0),
  transaction_id uuid UNIQUE REFERENCES public.coin_transactions(id) ON DELETE RESTRICT,
  purchased_at timestamptz,
  verified_at timestamptz NOT NULL DEFAULT now(),
  consumed_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX coin_play_purchases_user_created_idx
  ON public.coin_play_purchases (user_id, created_at DESC);
CREATE INDEX coin_play_purchases_order_idx
  ON public.coin_play_purchases (order_id) WHERE order_id IS NOT NULL;

ALTER TABLE public.coin_play_purchases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.coin_play_purchases FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.coin_play_purchases TO service_role;

-- Called only by the trusted server after Google Play Developer API confirms
-- PURCHASED state, package name, product ID and account association.
-- Product quantities are read from the server-owned package catalogue.
CREATE OR REPLACE FUNCTION public.coin_fulfill_play_purchase(
  _user_id uuid,
  _product_id text,
  _purchase_token_hash text,
  _order_id text,
  _purchased_at timestamptz
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_package public.coin_packages;
  v_purchase_id uuid;
  v_balance bigint;
  v_amount bigint;
  v_tx public.coin_transactions;
BEGIN
  IF current_setting('request.jwt.claim.role', true) <> 'service_role' THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF _user_id IS NULL OR _product_id IS NULL OR length(_product_id) > 150
     OR _purchase_token_hash IS NULL OR _purchase_token_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Invalid purchase data' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.coin_settings s
    WHERE s.id = 1 AND s.enabled = true AND s.purchases_enabled = true
  ) THEN
    RAISE EXCEPTION 'VIP Coin purchases are disabled' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_package
  FROM public.coin_packages p
  WHERE p.play_product_id = _product_id AND p.enabled = true
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unknown or disabled Play product' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = _user_id AND NOT p.is_banned AND NOT p.is_suspended
  ) THEN
    RAISE EXCEPTION 'Member is not eligible' USING ERRCODE = 'check_violation';
  END IF;

  v_amount := v_package.coins::bigint + v_package.bonus_coins::bigint;

  INSERT INTO public.coin_play_purchases (
    user_id, package_id, product_id, purchase_token_hash, order_id,
    purchase_state, coins_credited, purchased_at
  ) VALUES (
    _user_id, v_package.id, _product_id, _purchase_token_hash, _order_id,
    'verified', v_amount, _purchased_at
  )
  ON CONFLICT (purchase_token_hash) DO NOTHING
  RETURNING id INTO v_purchase_id;

  IF v_purchase_id IS NULL THEN
    RETURN jsonb_build_object('status', 'already_processed');
  END IF;

  INSERT INTO public.coin_wallets (user_id)
  VALUES (_user_id) ON CONFLICT (user_id) DO NOTHING;

  SELECT w.balance INTO v_balance
  FROM public.coin_wallets w WHERE w.user_id = _user_id FOR UPDATE;

  INSERT INTO public.coin_transactions (
    user_id, amount, balance_after, kind, reason, reference, created_by
  ) VALUES (
    _user_id, v_amount, v_balance + v_amount, 'purchase',
    'Google Play VIP Coins purchase: ' || _product_id,
    'google_play:' || _purchase_token_hash, NULL
  ) RETURNING * INTO v_tx;

  UPDATE public.coin_wallets
  SET balance = v_balance + v_amount,
      lifetime_earned = lifetime_earned + v_amount,
      updated_at = now()
  WHERE user_id = _user_id;

  UPDATE public.coin_play_purchases
  SET transaction_id = v_tx.id
  WHERE id = v_purchase_id;

  RETURN jsonb_build_object(
    'status', 'credited',
    'coins', v_amount,
    'balance', v_tx.balance_after,
    'transaction_id', v_tx.id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.coin_fulfill_play_purchase(uuid, text, text, text, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.coin_fulfill_play_purchase(uuid, text, text, text, timestamptz)
  TO service_role;
