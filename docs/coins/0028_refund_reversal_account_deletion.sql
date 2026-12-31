-- Follow-up to 0027 (Google Play refund reversal ledger).
--
-- Problem: 0027 links a refund reversal to the member, the purchase and the coin
-- transaction with ON DELETE RESTRICT, so a member whose refund was reversed can
-- never delete their account.
--
-- Owner decision (31 Dec 2026): account deletion must work, and the refund record
-- is kept without the member's identity. The amounts, the Google notification ID,
-- the confirming admin and the date stay; the links to the member, their purchase
-- row and their coin transaction are cleared when those rows go with the account.
--
-- The record stays append-only: no direct UPDATE or DELETE is ever allowed. The
-- only permitted change is a foreign-key action clearing those three links.

ALTER TABLE public.coin_play_refund_reversals
  ALTER COLUMN user_id DROP NOT NULL,
  ALTER COLUMN purchase_id DROP NOT NULL;

ALTER TABLE public.coin_play_refund_reversals
  DROP CONSTRAINT coin_play_refund_reversals_user_id_fkey,
  DROP CONSTRAINT coin_play_refund_reversals_purchase_id_fkey,
  DROP CONSTRAINT coin_play_refund_reversals_transaction_id_fkey,
  -- check2 is 0027's rule "coins moved <=> transaction present"; replaced below.
  DROP CONSTRAINT coin_play_refund_reversals_check2;

ALTER TABLE public.coin_play_refund_reversals
  ADD CONSTRAINT coin_play_refund_reversals_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD CONSTRAINT coin_play_refund_reversals_purchase_id_fkey
    FOREIGN KEY (purchase_id) REFERENCES public.coin_play_purchases(id) ON DELETE SET NULL,
  ADD CONSTRAINT coin_play_refund_reversals_transaction_id_fkey
    FOREIGN KEY (transaction_id) REFERENCES public.coin_transactions(id) ON DELETE SET NULL,
  -- A reversal that moved no coins never has a transaction. One that moved coins
  -- has one when written (enforced by the trigger below) and loses the link only
  -- when the member's coin history is removed with their account.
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

  -- pg_trigger_depth() > 1 means the change comes from a foreign-key action,
  -- never from a statement aimed at this table.
  IF TG_OP = 'UPDATE' AND pg_trigger_depth() > 1
     AND (NEW.user_id IS NULL OR NEW.user_id IS NOT DISTINCT FROM OLD.user_id)
     AND (NEW.purchase_id IS NULL OR NEW.purchase_id IS NOT DISTINCT FROM OLD.purchase_id)
     AND (NEW.transaction_id IS NULL OR NEW.transaction_id IS NOT DISTINCT FROM OLD.transaction_id)
     AND (NEW.id, NEW.pubsub_message_id, NEW.coins_due, NEW.coins_reversed, NEW.coins_deficit,
          NEW.creator_rewards_review_required, NEW.confirmed_by, NEW.confirmed_at)
         IS NOT DISTINCT FROM
         (OLD.id, OLD.pubsub_message_id, OLD.coins_due, OLD.coins_reversed, OLD.coins_deficit,
          OLD.creator_rewards_review_required, OLD.confirmed_by, OLD.confirmed_at) THEN
    -- Only the three links may be cleared, and only because the member's rows
    -- were removed with their account. Every other column must be untouched.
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

COMMENT ON TABLE public.coin_play_refund_reversals IS
  'Append-only audit of admin-confirmed Google Play void/refund reversals. When the member deletes their account the record is kept without their identity: user_id, purchase_id and transaction_id are cleared.';

-- Cover the foreign keys that 0023 and 0027 left without an index.
CREATE INDEX IF NOT EXISTS coin_play_purchases_package_idx
  ON public.coin_play_purchases (package_id);
CREATE INDEX IF NOT EXISTS coin_play_refund_reversals_transaction_idx
  ON public.coin_play_refund_reversals (transaction_id);
