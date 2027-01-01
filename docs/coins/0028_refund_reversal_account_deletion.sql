-- Preserve refund reversal audit facts while allowing the member to delete their account.
-- The identity-bearing links are nulled by FK actions; financial facts remain append-only.

ALTER TABLE public.coin_play_refund_reversals
  ALTER COLUMN user_id DROP NOT NULL,
  ALTER COLUMN purchase_id DROP NOT NULL;

-- Locate the original table-level CHECK by its expression instead of relying on
-- PostgreSQL's generated constraint name (which can differ by schema history).
DO $$
DECLARE
  v_constraint text;
BEGIN
  SELECT c.conname INTO v_constraint
  FROM pg_constraint c
  WHERE c.conrelid = 'public.coin_play_refund_reversals'::regclass
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) LIKE '%coins_reversed%transaction_id%';
  IF v_constraint IS NULL THEN
    RAISE EXCEPTION 'Could not find the original refund reversal transaction consistency CHECK';
  END IF;
  EXECUTE format('ALTER TABLE public.coin_play_refund_reversals DROP CONSTRAINT %I', v_constraint);
END $$;

ALTER TABLE public.coin_play_refund_reversals
  DROP CONSTRAINT coin_play_refund_reversals_user_id_fkey,
  DROP CONSTRAINT coin_play_refund_reversals_purchase_id_fkey,
  DROP CONSTRAINT coin_play_refund_reversals_transaction_id_fkey,
  ADD CONSTRAINT coin_play_refund_reversals_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD CONSTRAINT coin_play_refund_reversals_purchase_id_fkey
    FOREIGN KEY (purchase_id) REFERENCES public.coin_play_purchases(id) ON DELETE SET NULL,
  ADD CONSTRAINT coin_play_refund_reversals_transaction_id_fkey
    FOREIGN KEY (transaction_id) REFERENCES public.coin_transactions(id) ON DELETE SET NULL,
  ADD CONSTRAINT coin_play_refund_reversals_no_tx_when_nothing_reversed
    CHECK (coins_reversed > 0 OR transaction_id IS NULL);

CREATE OR REPLACE FUNCTION public.coin_play_refund_reversals_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.user_id IS NULL OR NEW.purchase_id IS NULL
       OR (NEW.coins_reversed > 0 AND NEW.transaction_id IS NULL) THEN
      RAISE EXCEPTION 'A refund reversal needs its member, purchase and coin transaction'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND pg_trigger_depth() > 1
     AND (NEW.user_id IS NULL OR NEW.user_id IS NOT DISTINCT FROM OLD.user_id)
     AND (NEW.purchase_id IS NULL OR NEW.purchase_id IS NOT DISTINCT FROM OLD.purchase_id)
     AND (NEW.transaction_id IS NULL OR NEW.transaction_id IS NOT DISTINCT FROM OLD.transaction_id)
     AND (NEW.id, NEW.pubsub_message_id, NEW.coins_due, NEW.coins_reversed, NEW.coins_deficit,
          NEW.creator_rewards_review_required, NEW.confirmed_by, NEW.confirmed_at)
         IS NOT DISTINCT FROM
         (OLD.id, OLD.pubsub_message_id, OLD.coins_due, OLD.coins_reversed, OLD.coins_deficit,
          OLD.creator_rewards_review_required, OLD.confirmed_by, OLD.confirmed_at) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Google Play refund reversal records cannot be changed or deleted'
    USING ERRCODE = 'check_violation';
END $$;
REVOKE ALL ON FUNCTION public.coin_play_refund_reversals_immutable()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER coin_play_refund_reversals_insert_guard
  BEFORE INSERT ON public.coin_play_refund_reversals
  FOR EACH ROW EXECUTE FUNCTION public.coin_play_refund_reversals_immutable();

CREATE INDEX IF NOT EXISTS coin_play_purchases_package_idx
  ON public.coin_play_purchases (package_id);
CREATE INDEX IF NOT EXISTS coin_play_refund_reversals_transaction_idx
  ON public.coin_play_refund_reversals (transaction_id);

COMMENT ON TABLE public.coin_play_refund_reversals IS
  'Append-only refund reversal audit. Account deletion clears member, purchase and transaction links while retaining financial facts and notification/admin audit fields.';
