-- ============ VIP Coins: settings and catalogues ============
CREATE TABLE public.coin_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  enabled boolean NOT NULL DEFAULT false,
  daily_login_coins integer NOT NULL DEFAULT 0 CHECK (daily_login_coins BETWEEN 0 AND 100000),
  referral_coins integer NOT NULL DEFAULT 0 CHECK (referral_coins BETWEEN 0 AND 100000),
  -- Purchases stay locked until payment and Google Play Billing are reviewed.
  purchases_enabled boolean NOT NULL DEFAULT false CHECK (purchases_enabled = false),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

CREATE TABLE public.coin_activity_rewards (
  key text PRIMARY KEY,
  label text NOT NULL,
  coins integer NOT NULL DEFAULT 0 CHECK (coins BETWEEN 0 AND 100000),
  daily_limit integer NOT NULL DEFAULT 1 CHECK (daily_limit BETWEEN 1 AND 1000),
  enabled boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.coin_packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  coins integer NOT NULL CHECK (coins BETWEEN 1 AND 10000000),
  bonus_coins integer NOT NULL DEFAULT 0 CHECK (bonus_coins BETWEEN 0 AND 10000000),
  price numeric(10,2) NOT NULL CHECK (price >= 0),
  currency text NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
  play_product_id text,
  enabled boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.coin_spend_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL CHECK (category IN ('gift','boost','vip_feature')),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  cost integer NOT NULL CHECK (cost BETWEEN 1 AND 10000000),
  duration_hours integer CHECK (duration_hours IS NULL OR duration_hours BETWEEN 1 AND 8760),
  enabled boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============ VIP Coins: wallets and ledger ============
CREATE TABLE public.coin_wallets (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  balance bigint NOT NULL DEFAULT 0 CHECK (balance >= 0),
  lifetime_earned bigint NOT NULL DEFAULT 0 CHECK (lifetime_earned >= 0),
  lifetime_spent bigint NOT NULL DEFAULT 0 CHECK (lifetime_spent >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.coin_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  amount bigint NOT NULL CHECK (amount <> 0),
  balance_after bigint NOT NULL CHECK (balance_after >= 0),
  kind text NOT NULL CHECK (kind IN ('daily_login','referral','activity','admin_adjustment','spend','purchase')),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  reference text UNIQUE,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX coin_transactions_user_created_idx ON public.coin_transactions (user_id, created_at DESC);
CREATE INDEX coin_transactions_created_idx ON public.coin_transactions (created_at DESC, id);
CREATE INDEX coin_transactions_kind_created_idx ON public.coin_transactions (kind, created_at DESC);

-- ============ Grants: nobody writes wallets or the ledger through the API ============
GRANT SELECT ON public.coin_settings, public.coin_activity_rewards, public.coin_packages, public.coin_spend_items TO authenticated;
GRANT ALL ON public.coin_settings, public.coin_activity_rewards, public.coin_packages, public.coin_spend_items TO service_role;
GRANT SELECT ON public.coin_wallets, public.coin_transactions TO authenticated;
GRANT SELECT ON public.coin_wallets, public.coin_transactions TO service_role;

ALTER TABLE public.coin_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coin_activity_rewards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coin_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coin_spend_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coin_wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coin_transactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins read coin settings" ON public.coin_settings FOR SELECT TO authenticated USING ((select private.is_admin()));
CREATE POLICY "Admins read coin activity rewards" ON public.coin_activity_rewards FOR SELECT TO authenticated USING ((select private.is_admin()));
CREATE POLICY "Admins read coin packages" ON public.coin_packages FOR SELECT TO authenticated USING ((select private.is_admin()));
CREATE POLICY "Admins read coin spend items" ON public.coin_spend_items FOR SELECT TO authenticated USING ((select private.is_admin()));
CREATE POLICY "Members read own wallet, admins read all" ON public.coin_wallets FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) OR (select private.is_admin()));
CREATE POLICY "Members read own coin history, admins read all" ON public.coin_transactions FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) OR (select private.is_admin()));

-- ============ The ledger cannot be edited or deleted ============
CREATE FUNCTION public.coin_transactions_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    -- Only the cascade from deleting the member's account removes history.
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Coin transactions cannot be changed or deleted' USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER coin_transactions_immutable BEFORE UPDATE OR DELETE ON public.coin_transactions
  FOR EACH ROW EXECUTE FUNCTION public.coin_transactions_immutable();

CREATE TRIGGER coin_settings_updated_at BEFORE UPDATE ON public.coin_settings FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER coin_activity_rewards_updated_at BEFORE UPDATE ON public.coin_activity_rewards FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER coin_packages_updated_at BEFORE UPDATE ON public.coin_packages FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER coin_spend_items_updated_at BEFORE UPDATE ON public.coin_spend_items FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============ The only way a balance changes ============
CREATE FUNCTION private.coin_apply(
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
  IF _kind <> 'admin_adjustment'
     AND NOT COALESCE((SELECT s.enabled FROM public.coin_settings s WHERE s.id = 1), false) THEN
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
REVOKE ALL ON FUNCTION private.coin_apply(uuid, bigint, text, text, text, uuid) FROM PUBLIC, anon, authenticated;

-- Admin adjustment: checks the admin role, changes the balance and writes the audit log together.
CREATE FUNCTION public.coin_admin_adjust(_admin_id uuid, _user_id uuid, _amount bigint, _reason text)
RETURNS public.coin_transactions
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_tx public.coin_transactions;
BEGIN
  IF _admin_id IS NULL OR NOT private.has_role(_admin_id, 'admin') THEN
    RAISE EXCEPTION 'Forbidden: admin only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF _amount IS NULL OR abs(_amount) > 1000000 THEN
    RAISE EXCEPTION 'An adjustment can be at most 1,000,000 coins' USING ERRCODE = 'check_violation';
  END IF;
  v_tx := private.coin_apply(_user_id, _amount, 'admin_adjustment', _reason, NULL, _admin_id);
  INSERT INTO public.admin_activity_logs (admin_id, action, target_type, target_id, details)
  VALUES (_admin_id, 'coin_adjustment', 'user', _user_id::text,
    jsonb_build_object('amount', _amount, 'reason', btrim(_reason), 'transaction_id', v_tx.id, 'balance_after', v_tx.balance_after));
  RETURN v_tx;
END $$;
REVOKE ALL ON FUNCTION public.coin_admin_adjust(uuid, uuid, bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.coin_admin_adjust(uuid, uuid, bigint, text) TO service_role;

CREATE FUNCTION public.coin_admin_totals()
RETURNS TABLE(wallets bigint, total_balance bigint, total_credited bigint, total_debited bigint, transactions bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT
    (SELECT count(*) FROM public.coin_wallets),
    (SELECT COALESCE(sum(balance), 0)::bigint FROM public.coin_wallets),
    (SELECT COALESCE(sum(lifetime_earned), 0)::bigint FROM public.coin_wallets),
    (SELECT COALESCE(sum(lifetime_spent), 0)::bigint FROM public.coin_wallets),
    (SELECT count(*) FROM public.coin_transactions);
$$;
REVOKE ALL ON FUNCTION public.coin_admin_totals() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.coin_admin_totals() TO service_role;

-- ============ Starting rows (everything off) ============
INSERT INTO public.coin_settings (id) VALUES (1);
INSERT INTO public.coin_activity_rewards (key, label, sort_order) VALUES
  ('approved_photo_post', 'Approved photo post', 1),
  ('approved_text_post', 'Approved text post', 2),
  ('approved_marriage_profile', 'Approved Marriage Profile', 3),
  ('profile_completed', 'Completed profile details', 4);