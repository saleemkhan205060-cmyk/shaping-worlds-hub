-- VIP Coins balance-split rollback (migration 0015).
-- MANUAL / OWNER-APPROVAL ONLY. Do not run automatically.
--
-- This restores the pre-0015 schema and routines from migration 0014.
-- It is lossless only while purchased_balance is zero for every wallet and
-- purchased_balance_after is zero for every transaction. Verify that first.
-- If any purchased balance/history exists, STOP: this rollback would erase
-- the free-vs-purchased distinction and must not be used.
--
-- Run as the database migration owner in one transaction.

BEGIN;

-- Restore the original member overview function (migration 0014).
DROP FUNCTION public.coin_member_overview();
ALTER FUNCTION public.coin_member_overview_legacy() RENAME TO coin_member_overview;
REVOKE ALL ON FUNCTION public.coin_member_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coin_member_overview() TO authenticated;

-- Restore private.coin_apply exactly to the migration-0014 balance behavior.
CREATE OR REPLACE FUNCTION private.coin_apply(
  _user_id uuid, _amount bigint, _kind text, _reason text, _reference text, _actor uuid
) RETURNS public.coin_transactions
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_balance bigint;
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
  SELECT w.balance INTO v_balance FROM public.coin_wallets w WHERE w.user_id = _user_id FOR UPDATE;

  IF v_balance + _amount < 0 THEN
    RAISE EXCEPTION 'Not enough coins: balance is %', v_balance USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.coin_transactions (user_id, amount, balance_after, kind, reason, reference, created_by)
  VALUES (_user_id, _amount, v_balance + _amount, _kind, btrim(_reason), _reference, _actor)
  RETURNING * INTO v_tx;

  UPDATE public.coin_wallets w SET
    balance = v_balance + _amount,
    lifetime_earned = w.lifetime_earned + GREATEST(_amount, 0),
    lifetime_spent = w.lifetime_spent + GREATEST(-_amount, 0),
    updated_at = now()
  WHERE w.user_id = _user_id;

  RETURN v_tx;
END $$;
REVOKE ALL ON FUNCTION private.coin_apply(uuid, bigint, text, text, text, uuid)
  FROM PUBLIC, anon, authenticated;

-- Remove the balance-split consistency constraints and bucket columns.
ALTER TABLE public.coin_transactions
  DROP CONSTRAINT IF EXISTS coin_transactions_balance_split_check,
  DROP COLUMN IF EXISTS free_balance_after,
  DROP COLUMN IF EXISTS purchased_balance_after;

ALTER TABLE public.coin_wallets
  DROP CONSTRAINT IF EXISTS coin_wallets_balance_split_check,
  DROP COLUMN IF EXISTS free_balance,
  DROP COLUMN IF EXISTS purchased_balance;

COMMIT;

-- The coin_transactions_immutable trigger remains installed. Purchases remain
-- disabled by the restored coin_apply function.
