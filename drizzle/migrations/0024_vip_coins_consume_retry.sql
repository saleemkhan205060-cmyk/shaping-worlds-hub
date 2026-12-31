-- Track Google Play consumption independently from the atomic coin credit.
-- This migration is staged only; do not apply to production without approval.
ALTER TABLE public.coin_play_purchases
  ADD COLUMN IF NOT EXISTS consumption_state text NOT NULL DEFAULT 'pending'
    CHECK (consumption_state IN ('pending', 'consumed'));

CREATE INDEX IF NOT EXISTS coin_play_purchases_consume_retry_idx
  ON public.coin_play_purchases (updated_at ASC)
  WHERE consumption_state = 'pending' AND status = 'credited';

CREATE OR REPLACE FUNCTION public.coin_play_mark_consumed(
  _purchase_token_hash text
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_updated integer;
BEGIN
  IF _purchase_token_hash IS NULL OR _purchase_token_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Invalid purchase token fingerprint' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.coin_play_purchases
  SET consumption_state = 'consumed', updated_at = now()
  WHERE purchase_token_hash = _purchase_token_hash
    AND status = 'credited'
    AND consumption_state = 'pending';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0 OR EXISTS (
    SELECT 1 FROM public.coin_play_purchases
    WHERE purchase_token_hash = _purchase_token_hash
      AND status = 'credited'
      AND consumption_state = 'consumed'
  );
END $$;

REVOKE ALL ON FUNCTION public.coin_play_mark_consumed(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.coin_play_mark_consumed(text) TO service_role;

COMMENT ON COLUMN public.coin_play_purchases.consumption_state IS
  'Google Play consume lifecycle; pending rows are eligible for server-side retry.';
