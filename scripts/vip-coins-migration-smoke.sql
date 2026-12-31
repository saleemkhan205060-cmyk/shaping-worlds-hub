-- Assertions for the isolated local-Supabase VIP Coins migration test.
DO $$
DECLARE
  v_purchases_enabled boolean;
  v_function_def text;
BEGIN
  SELECT purchases_enabled INTO v_purchases_enabled
  FROM public.coin_settings WHERE id = 1;
  IF v_purchases_enabled IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Safety gate failed: purchases_enabled must remain false';
  END IF;

  IF to_regclass('public.coin_play_purchases') IS NULL
     OR to_regclass('public.coin_play_rtdn_events') IS NULL
     OR to_regclass('public.coin_play_refund_reversals') IS NULL THEN
    RAISE EXCEPTION 'One or more Google Play billing tables are missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'coin_play_purchases'
      AND column_name IN ('purchase_token_ciphertext','purchase_token_nonce','purchase_token_key_version')
    GROUP BY table_schema, table_name
    HAVING count(*) = 3
  ) THEN
    RAISE EXCEPTION 'Encrypted purchase token columns are incomplete';
  END IF;

  IF has_function_privilege('anon',
       'public.coin_play_credit_verified(uuid,uuid,text,text,text)', 'EXECUTE')
     OR has_function_privilege('authenticated',
       'public.coin_play_credit_verified(uuid,uuid,text,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Purchase credit RPC must not be executable by anon/authenticated';
  END IF;

  IF has_function_privilege('anon',
       'public.coin_play_apply_confirmed_refund(text,text,uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated',
       'public.coin_play_apply_confirmed_refund(text,text,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Refund reversal RPC must not be executable by anon/authenticated';
  END IF;

  IF (
    SELECT count(*) FROM pg_constraint c
    WHERE c.conrelid = 'public.coin_play_refund_reversals'::regclass
      AND c.contype = 'f' AND c.confdeltype = 'n'
  ) <> 3 THEN
    RAISE EXCEPTION 'Refund reversal member/purchase/transaction links must use ON DELETE SET NULL';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    WHERE c.conrelid = 'public.coin_profile_design_ownership'::regclass
      AND c.conname = 'coin_profile_design_ownership_transaction_id_fkey'
      AND c.contype = 'f' AND c.confdeltype = 'c'
  ) THEN
    RAISE EXCEPTION 'Profile design ownership transaction link must use ON DELETE CASCADE';
  END IF;

  SELECT pg_get_functiondef(p.oid) INTO v_function_def
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'coin_play_refund_reversals_immutable';
  IF v_function_def IS NULL OR position('pg_trigger_depth() > 1' IN v_function_def) = 0
     OR position('NEW.coins_due' IN v_function_def) = 0 THEN
    RAISE EXCEPTION 'Refund reversal immutability trigger is missing the guarded FK-nullification rule';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.coin_play_refund_reversals'::regclass
      AND tgname = 'coin_play_refund_reversals_immutable'
      AND NOT tgisinternal
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.coin_play_refund_reversals'::regclass
      AND tgname = 'coin_play_refund_reversals_insert_guard'
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'Refund reversal immutability or insert guard trigger is not installed';
  END IF;
END $$;
