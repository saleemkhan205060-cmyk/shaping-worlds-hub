-- Google Play one-time product purchase ledger.
-- This migration keeps VIP Coins and purchases OFF. Only a trusted server using
-- the service_role key may call the verification/credit routines.

-- The existing purchases_enabled = false constraint is deliberately preserved.
-- Any future activation requires a separate reviewed migration and explicit approval.

CREATE TABLE public.coin_play_purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  package_id uuid NOT NULL REFERENCES public.coin_packages(id),
  product_id text NOT NULL CHECK (length(btrim(product_id)) BETWEEN 1 AND 120),
  purchase_token_hash text NOT NULL UNIQUE CHECK (purchase_token_hash ~ '^[a-f0-9]{64}$'),
  order_id text UNIQUE,
  coins_credited bigint NOT NULL CHECK (coins_credited > 0),
  status text NOT NULL DEFAULT 'credited' CHECK (status IN ('credited','refunded','revoked')),
  transaction_id uuid,
  purchased_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX coin_play_purchases_user_idx
  ON public.coin_play_purchases (user_id, purchased_at DESC);
CREATE INDEX coin_play_purchases_status_idx
  ON public.coin_play_purchases (status, updated_at DESC);

ALTER TABLE public.coin_play_purchases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.coin_play_purchases FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.coin_play_purchases TO service_role;
CREATE POLICY "Admins read Google Play purchase ledger"
  ON public.coin_play_purchases FOR SELECT TO authenticated
  USING ((select private.is_admin()));

-- Called only after the server has independently verified PURCHASED state,
-- package/product match, app package name, and purchase token with Google.
CREATE OR REPLACE FUNCTION public.coin_play_credit_verified(
  _user_id uuid,
  _package_id uuid,
  _product_id text,
  _purchase_token_hash text,
  _order_id text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_package public.coin_packages;
  v_settings public.coin_settings;
  v_balance bigint;
  v_free bigint;
  v_purchased bigint;
  v_new_balance bigint;
  v_new_purchased bigint;
  v_tx public.coin_transactions;
  v_purchase public.coin_play_purchases;
BEGIN
  SELECT * INTO v_settings FROM public.coin_settings WHERE id = 1 FOR SHARE;
  IF NOT FOUND OR NOT v_settings.enabled OR NOT v_settings.purchases_enabled THEN
    RAISE EXCEPTION 'VIP Coin purchases are disabled' USING ERRCODE = 'check_violation';
  END IF;
  IF _user_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = _user_id AND NOT p.is_banned AND NOT p.is_suspended
  ) THEN
    RAISE EXCEPTION 'Member is not eligible' USING ERRCODE = 'check_violation';
  END IF;
  IF _purchase_token_hash IS NULL OR _purchase_token_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Invalid purchase token fingerprint' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_package FROM public.coin_packages
  WHERE id = _package_id AND enabled AND play_product_id = _product_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Coin package is unavailable' USING ERRCODE = 'check_violation'; END IF;

  INSERT INTO public.coin_play_purchases
    (user_id, package_id, product_id, purchase_token_hash, order_id, coins_credited)
  VALUES (_user_id, _package_id, _product_id, _purchase_token_hash, _order_id,
    v_package.coins::bigint + v_package.bonus_coins::bigint)
  ON CONFLICT DO NOTHING
  RETURNING * INTO v_purchase;

  IF NOT FOUND THEN
    SELECT * INTO v_purchase FROM public.coin_play_purchases
    WHERE purchase_token_hash = _purchase_token_hash OR (_order_id IS NOT NULL AND order_id = _order_id);
    IF v_purchase.user_id IS DISTINCT FROM _user_id
       OR v_purchase.product_id IS DISTINCT FROM _product_id
       OR v_purchase.package_id IS DISTINCT FROM _package_id THEN
      RAISE EXCEPTION 'Purchase token was already used by another account or product'
        USING ERRCODE = 'unique_violation';
    END IF;
    RETURN jsonb_build_object('status', 'already_processed', 'transaction_id', v_purchase.transaction_id);
  END IF;

  INSERT INTO public.coin_wallets (user_id) VALUES (_user_id) ON CONFLICT (user_id) DO NOTHING;
  SELECT balance, free_balance, purchased_balance
    INTO v_balance, v_free, v_purchased
  FROM public.coin_wallets WHERE user_id = _user_id FOR UPDATE;

  -- Verified Play purchases are credited only to the purchased bucket. The
  -- generic private.coin_apply routine intentionally continues rejecting
  -- purchase credits; this dedicated service-role function is the sole path.
  v_new_purchased := v_purchased + v_purchase.coins_credited;
  v_new_balance := v_free + v_new_purchased;

  INSERT INTO public.coin_transactions
    (user_id, amount, balance_after, free_balance_after, purchased_balance_after,
     kind, reason, reference, created_by)
  VALUES (_user_id, v_purchase.coins_credited, v_new_balance, v_free, v_new_purchased,
    'purchase', 'Google Play coin package: ' || v_package.name,
    'google-play:' || v_purchase.purchase_token_hash, NULL)
  RETURNING * INTO v_tx;

  UPDATE public.coin_wallets SET
    balance = v_tx.balance_after,
    free_balance = v_tx.free_balance_after,
    purchased_balance = v_tx.purchased_balance_after,
    lifetime_earned = lifetime_earned + v_purchase.coins_credited,
    updated_at = now()
  WHERE user_id = _user_id;

  UPDATE public.coin_play_purchases SET transaction_id = v_tx.id
  WHERE id = v_purchase.id;

  RETURN jsonb_build_object(
    'status', 'credited',
    'transaction_id', v_tx.id,
    'coins', v_purchase.coins_credited,
    'balance', v_tx.balance_after
  );
END $$;
REVOKE ALL ON FUNCTION public.coin_play_credit_verified(uuid, uuid, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.coin_play_credit_verified(uuid, uuid, text, text, text)
  TO service_role;

COMMENT ON TABLE public.coin_play_purchases IS
  'Server-verified Google Play purchases. Token values are never stored; only SHA-256 fingerprints.';
