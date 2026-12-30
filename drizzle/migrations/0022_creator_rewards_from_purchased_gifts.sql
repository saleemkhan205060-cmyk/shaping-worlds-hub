-- Creator Rewards: only the Purchased Coins portion of a gift can earn points.
-- Historical gifts receive zero rewards. No cash conversion or payout is enabled.
--
-- REVIEW COPY - registered as migration 0022 in drizzle/migrations/meta/_journal.json.
-- Do not apply to production until the owner explicitly approves the migration.
--
-- Deletion rules:
--   * member -> reward wallet / reward history: ON DELETE CASCADE (owner, 30 Dec 2026:
--     reward history is removed with the member's account, like the coin history).
--   * gift -> reward history: ON DELETE SET NULL. A gift row disappears when its
--     SENDER deletes their account; the recipient's reward entry must survive so
--     the recipient's history still adds up to their reward balance.

ALTER TABLE public.coin_gifts
  ADD COLUMN purchased_cost integer NOT NULL DEFAULT 0 CHECK (purchased_cost >= 0 AND purchased_cost <= cost),
  ADD COLUMN creator_reward_amount integer NOT NULL DEFAULT 0 CHECK (creator_reward_amount >= 0 AND creator_reward_amount <= purchased_cost);

COMMENT ON COLUMN public.coin_gifts.purchased_cost IS
  'Amount of this gift paid from the sender purchased VIP Coins bucket.';
COMMENT ON COLUMN public.coin_gifts.creator_reward_amount IS
  'Creator Reward points credited to the recipient; historical gifts remain zero.';

CREATE TABLE public.creator_reward_wallets (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  balance bigint NOT NULL DEFAULT 0 CHECK (balance >= 0),
  lifetime_earned bigint NOT NULL DEFAULT 0 CHECK (lifetime_earned >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.creator_reward_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  -- NULL only after the gift row was removed with its sender's account.
  gift_id uuid UNIQUE REFERENCES public.coin_gifts(id) ON DELETE SET NULL,
  amount bigint NOT NULL CHECK (amount > 0),
  balance_after bigint NOT NULL CHECK (balance_after >= amount),
  reason text NOT NULL DEFAULT 'Gift received',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX creator_reward_transactions_user_created_idx
  ON public.creator_reward_transactions (user_id, created_at DESC);

REVOKE ALL ON public.creator_reward_wallets, public.creator_reward_transactions
  FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.creator_reward_wallets, public.creator_reward_transactions TO authenticated, service_role;

ALTER TABLE public.creator_reward_wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_reward_transactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members read own Creator Rewards, admins read all"
  ON public.creator_reward_wallets FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT private.is_admin()));
CREATE POLICY "Members read own Creator Reward history, admins read all"
  ON public.creator_reward_transactions FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT private.is_admin()));

CREATE FUNCTION public.creator_reward_transactions_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  -- pg_trigger_depth() > 1 means the change comes from a foreign-key action,
  -- never from a statement aimed at this table.
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    -- Only the cascade from deleting the member's account removes history.
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND pg_trigger_depth() > 1
     AND OLD.gift_id IS NOT NULL AND NEW.gift_id IS NULL
     AND (NEW.id, NEW.user_id, NEW.amount, NEW.balance_after, NEW.reason, NEW.created_at)
         IS NOT DISTINCT FROM
         (OLD.id, OLD.user_id, OLD.amount, OLD.balance_after, OLD.reason, OLD.created_at) THEN
    -- Only the gift link may be cleared, and only because the gift row was
    -- removed with its sender's account. Every other column must be untouched.
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Creator Reward transactions cannot be changed or deleted'
    USING ERRCODE = 'check_violation';
END $$;
REVOKE ALL ON FUNCTION public.creator_reward_transactions_immutable()
  FROM PUBLIC, anon, authenticated;
CREATE TRIGGER creator_reward_transactions_immutable
  BEFORE UPDATE OR DELETE ON public.creator_reward_transactions
  FOR EACH ROW EXECUTE FUNCTION public.creator_reward_transactions_immutable();

CREATE FUNCTION private.creator_reward_credit(_recipient uuid, _gift uuid, _amount bigint)
RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_balance bigint;
  v_new_balance bigint;
BEGIN
  IF _amount IS NULL OR _amount <= 0 THEN
    RETURN 0;
  END IF;

  INSERT INTO public.creator_reward_wallets (user_id)
  VALUES (_recipient)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT w.balance INTO v_balance
  FROM public.creator_reward_wallets w
  WHERE w.user_id = _recipient
  FOR UPDATE;

  v_new_balance := v_balance + _amount;

  INSERT INTO public.creator_reward_transactions (user_id, gift_id, amount, balance_after)
  VALUES (_recipient, _gift, _amount, v_new_balance);

  UPDATE public.creator_reward_wallets
  SET balance = v_new_balance,
      lifetime_earned = lifetime_earned + _amount,
      updated_at = now()
  WHERE user_id = _recipient;

  RETURN v_new_balance;
END $$;
REVOKE ALL ON FUNCTION private.creator_reward_credit(uuid, uuid, bigint)
  FROM PUBLIC, anon, authenticated;

-- Replace the idempotent gift routine while preserving its validation and retry behavior.
CREATE OR REPLACE FUNCTION public.coin_send_gift_once(_recipient uuid, _item uuid, _request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_item public.coin_spend_items;
  v_tx public.coin_transactions;
  v_gift uuid;
  v_existing public.coin_gifts;
  v_balance bigint;
  v_purchased_before bigint;
  v_purchased_after bigint;
  v_purchased_spent bigint;
  v_reward_amount bigint;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF _request_id IS NULL THEN
    RAISE EXCEPTION 'A gift request ID is required' USING ERRCODE = 'check_violation';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_uid::text || ':' || _request_id::text, 0)
  );

  SELECT * INTO v_existing
  FROM public.coin_gifts g
  WHERE g.sender_id = v_uid AND g.request_id = _request_id;

  IF FOUND THEN
    IF v_existing.recipient_id IS DISTINCT FROM _recipient
       OR v_existing.spend_item_id IS DISTINCT FROM _item THEN
      RAISE EXCEPTION 'This gift request ID was already used for a different gift'
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT w.balance INTO v_balance
    FROM public.coin_wallets w WHERE w.user_id = v_uid;
    RETURN jsonb_build_object(
      'gift_id', v_existing.id,
      'balance', COALESCE(v_balance, 0),
      'creator_reward_amount', v_existing.creator_reward_amount,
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

  INSERT INTO public.coin_wallets (user_id) VALUES (v_uid)
  ON CONFLICT (user_id) DO NOTHING;
  SELECT w.purchased_balance INTO v_purchased_before
  FROM public.coin_wallets w WHERE w.user_id = v_uid FOR UPDATE;

  v_tx := private.coin_apply(v_uid, -v_item.cost, 'spend', 'Gift: ' || v_item.name, NULL, v_uid);

  SELECT w.purchased_balance INTO v_purchased_after
  FROM public.coin_wallets w WHERE w.user_id = v_uid;
  v_purchased_spent := GREATEST(v_purchased_before - v_purchased_after, 0);
  v_reward_amount := v_purchased_spent;

  INSERT INTO public.coin_gifts (
    sender_id, recipient_id, spend_item_id, item_name, icon, cost, transaction_id,
    request_id, purchased_cost, creator_reward_amount
  )
  VALUES (
    v_uid, _recipient, v_item.id, v_item.name, v_item.icon, v_item.cost, v_tx.id,
    _request_id, v_purchased_spent, v_reward_amount
  )
  RETURNING id INTO v_gift;

  -- The recipient's reward balance is private to the recipient, so it is
  -- never returned to the sender.
  IF v_reward_amount > 0 THEN
    PERFORM private.creator_reward_credit(_recipient, v_gift, v_reward_amount);
  END IF;

  RETURN jsonb_build_object(
    'gift_id', v_gift,
    'balance', v_tx.balance_after,
    'creator_reward_amount', v_reward_amount,
    'duplicate', false
  );
END $$;

REVOKE ALL ON FUNCTION public.coin_send_gift_once(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coin_send_gift_once(uuid, uuid, uuid) TO authenticated;

CREATE FUNCTION public.creator_rewards_member_overview()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_wallet public.creator_reward_wallets;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO v_wallet
  FROM public.creator_reward_wallets w
  WHERE w.user_id = v_uid;

  RETURN jsonb_build_object(
    'balance', COALESCE(v_wallet.balance, 0),
    'lifetime_earned', COALESCE(v_wallet.lifetime_earned, 0),
    'cashout_enabled', false,
    'cashout_status', 'not_available'
  );
END $$;
REVOKE ALL ON FUNCTION public.creator_rewards_member_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.creator_rewards_member_overview() TO authenticated;