-- ============ Settings and catalogue additions ============
ALTER TABLE public.coin_settings
  ADD COLUMN test_mode boolean NOT NULL DEFAULT false,
  ADD COLUMN referral_daily_limit integer NOT NULL DEFAULT 5 CHECK (referral_daily_limit BETWEEN 1 AND 1000);

ALTER TABLE public.coin_spend_items
  ADD COLUMN icon text CHECK (icon IS NULL OR length(icon) BETWEEN 1 AND 16),
  ADD COLUMN effect text CHECK (effect IS NULL OR effect IN ('marriage_boost','suggested_boost','vip_badge'));

-- ============ New tables ============
CREATE TABLE public.coin_referral_codes (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{8}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.coin_referrals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  referred_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','rewarded','rejected')),
  transaction_id uuid,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  CHECK (referrer_id <> referred_id)
);
CREATE INDEX coin_referrals_referrer_idx ON public.coin_referrals (referrer_id, created_at DESC);
CREATE INDEX coin_referrals_status_idx ON public.coin_referrals (status, created_at DESC);

CREATE TABLE public.coin_gifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  spend_item_id uuid,
  item_name text NOT NULL,
  icon text,
  cost integer NOT NULL CHECK (cost > 0),
  transaction_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (sender_id <> recipient_id)
);
CREATE INDEX coin_gifts_recipient_idx ON public.coin_gifts (recipient_id, created_at DESC);
CREATE INDEX coin_gifts_sender_idx ON public.coin_gifts (sender_id, created_at DESC);
CREATE INDEX coin_gifts_created_idx ON public.coin_gifts (created_at DESC, id);

CREATE TABLE public.coin_entitlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  effect text NOT NULL CHECK (effect IN ('marriage_boost','suggested_boost','vip_badge')),
  spend_item_id uuid,
  item_name text NOT NULL,
  cost integer NOT NULL CHECK (cost > 0),
  transaction_id uuid NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  cancelled_at timestamptz,
  cancelled_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX coin_entitlements_user_idx ON public.coin_entitlements (user_id, effect, ends_at DESC);
CREATE INDEX coin_entitlements_effect_idx ON public.coin_entitlements (effect, ends_at);
CREATE INDEX coin_entitlements_created_idx ON public.coin_entitlements (created_at DESC, id);

-- Read-only for the app: every write goes through the routines below.
REVOKE ALL ON public.coin_referral_codes, public.coin_referrals, public.coin_gifts, public.coin_entitlements
  FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.coin_referral_codes, public.coin_referrals, public.coin_gifts, public.coin_entitlements
  TO authenticated, service_role;

ALTER TABLE public.coin_referral_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coin_referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coin_gifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coin_entitlements ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members read own invite code, admins read all" ON public.coin_referral_codes FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) OR (select private.is_admin()));
CREATE POLICY "Members read own referrals, admins read all" ON public.coin_referrals FOR SELECT TO authenticated
  USING (referrer_id = (select auth.uid()) OR referred_id = (select auth.uid()) OR (select private.is_admin()));
CREATE POLICY "Sender and recipient read gifts, admins read all" ON public.coin_gifts FOR SELECT TO authenticated
  USING (sender_id = (select auth.uid()) OR recipient_id = (select auth.uid()) OR (select private.is_admin()));
CREATE POLICY "Members read own boosts, admins read all" ON public.coin_entitlements FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) OR (select private.is_admin()));

-- ============ Helpers ============
-- Coins work for a member when the system is on, or in test mode for admins only.
CREATE FUNCTION private.coin_active_for(_uid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE((
    SELECT s.enabled OR (s.test_mode AND _uid IS NOT NULL AND private.has_role(_uid, 'admin'))
    FROM public.coin_settings s WHERE s.id = 1), false);
$$;
REVOKE ALL ON FUNCTION private.coin_active_for(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.coin_member_ok(_uid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles p
    WHERE p.id = _uid AND NOT p.is_banned AND NOT p.is_suspended);
$$;
REVOKE ALL ON FUNCTION private.coin_member_ok(uuid) FROM PUBLIC, anon, authenticated;

-- Email confirmed, Age, Gender, Country and a photo.
CREATE FUNCTION private.coin_profile_complete(_uid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = _uid AND u.email_confirmed_at IS NOT NULL)
    AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = _uid AND btrim(COALESCE(p.avatar_url, '')) <> '')
    AND EXISTS (SELECT 1 FROM public.profile_about a WHERE a.user_id = _uid
      AND a.age IS NOT NULL AND btrim(COALESCE(a.gender, '')) <> '' AND btrim(COALESCE(a.country, '')) <> '');
$$;
REVOKE ALL ON FUNCTION private.coin_profile_complete(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.coin_utc_day_start() RETURNS timestamptz
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT (date_trunc('day', now() AT TIME ZONE 'UTC')) AT TIME ZONE 'UTC';
$$;
REVOKE ALL ON FUNCTION private.coin_utc_day_start() FROM PUBLIC, anon, authenticated;

-- ============ The balance routine now also honours test mode (admins only) ============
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
REVOKE ALL ON FUNCTION private.coin_apply(uuid, bigint, text, text, text, uuid) FROM PUBLIC, anon, authenticated;

-- ============ Activity rewards ============
-- Pays one reward for one activity, once per reference, within the daily limit.
CREATE FUNCTION private.coin_reward_activity(_uid uuid, _key text, _ref text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_reward public.coin_activity_rewards;
  v_reference text := 'activity:' || _key || ':' || _ref;
  v_today integer;
BEGIN
  IF _uid IS NULL OR NOT private.coin_active_for(_uid) OR NOT private.coin_member_ok(_uid) THEN
    RETURN false;
  END IF;
  SELECT * INTO v_reward FROM public.coin_activity_rewards r WHERE r.key = _key;
  IF NOT FOUND OR NOT v_reward.enabled OR v_reward.coins <= 0 THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM public.coin_transactions t WHERE t.reference = v_reference) THEN RETURN false; END IF;

  SELECT count(*) INTO v_today FROM public.coin_transactions t
  WHERE t.user_id = _uid AND t.kind = 'activity'
    AND t.reference LIKE 'activity:' || _key || ':%'
    AND t.created_at >= private.coin_utc_day_start();
  IF v_today >= v_reward.daily_limit THEN RETURN false; END IF;

  PERFORM private.coin_apply(_uid, v_reward.coins, 'activity', v_reward.label, v_reference, NULL);
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION private.coin_reward_activity(uuid, text, text) FROM PUBLIC, anon, authenticated;

-- A reward problem must never stop the post from being published.
CREATE FUNCTION public.coin_reward_post() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.is_hidden OR NEW.is_private OR NOT private.coin_active_for(NEW.user_id) THEN
    RETURN NEW;
  END IF;
  BEGIN
    PERFORM private.coin_reward_activity(
      NEW.user_id,
      CASE WHEN NEW.media_type = 'image' THEN 'approved_photo_post'
           WHEN NEW.media_type = 'text' THEN 'approved_text_post' END,
      NEW.id::text);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'coin_reward_post: no reward for post %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.coin_reward_post() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER coin_reward_post AFTER INSERT ON public.posts
  FOR EACH ROW EXECUTE FUNCTION public.coin_reward_post();

-- A reward problem must never stop a Marriage Profile from being approved.
CREATE FUNCTION public.coin_reward_marriage_approved() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.status <> 'approved' OR OLD.status = 'approved' OR NOT private.coin_active_for(NEW.user_id) THEN
    RETURN NEW;
  END IF;
  BEGIN
    PERFORM private.coin_reward_activity(NEW.user_id, 'approved_marriage_profile', NEW.user_id::text);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'coin_reward_marriage_approved: no reward for %: %', NEW.user_id, SQLERRM;
  END;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.coin_reward_marriage_approved() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER coin_reward_marriage_approved AFTER UPDATE OF status ON public.marriage_profiles
  FOR EACH ROW EXECUTE FUNCTION public.coin_reward_marriage_approved();

-- ============ Referrals ============
-- Pays the inviting member once the invited member is successful
-- (email confirmed, Age, Gender, Country and a photo). Returns the new status.
CREATE FUNCTION private.coin_referral_settle(_referral_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_ref public.coin_referrals;
  v_coins integer;
  v_limit integer;
  v_today integer;
  v_tx public.coin_transactions;
BEGIN
  SELECT * INTO v_ref FROM public.coin_referrals r WHERE r.id = _referral_id FOR UPDATE;
  IF NOT FOUND OR v_ref.status <> 'pending' THEN RETURN COALESCE(v_ref.status, 'missing'); END IF;
  IF NOT private.coin_active_for(v_ref.referrer_id) THEN RETURN 'pending'; END IF;
  IF NOT private.coin_member_ok(v_ref.referrer_id) OR NOT private.coin_member_ok(v_ref.referred_id) THEN RETURN 'pending'; END IF;
  IF NOT private.coin_profile_complete(v_ref.referred_id) THEN RETURN 'pending'; END IF;

  SELECT s.referral_coins, s.referral_daily_limit INTO v_coins, v_limit FROM public.coin_settings s WHERE s.id = 1;
  IF COALESCE(v_coins, 0) <= 0 THEN RETURN 'pending'; END IF;

  SELECT count(*) INTO v_today FROM public.coin_transactions t
  WHERE t.user_id = v_ref.referrer_id AND t.kind = 'referral' AND t.created_at >= private.coin_utc_day_start();
  IF v_today >= v_limit THEN RETURN 'pending'; END IF;

  v_tx := private.coin_apply(v_ref.referrer_id, v_coins, 'referral', 'Successful referral',
    'referral:' || v_ref.referred_id::text, NULL);
  UPDATE public.coin_referrals r SET status = 'rewarded', transaction_id = v_tx.id, decided_at = now()
  WHERE r.id = v_ref.id;
  RETURN 'rewarded';
END $$;
REVOKE ALL ON FUNCTION private.coin_referral_settle(uuid) FROM PUBLIC, anon, authenticated;

-- A new member links themselves to an invite code, once.
CREATE FUNCTION public.coin_referral_attach(_code text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_referrer uuid;
  v_created timestamptz;
  v_id uuid;
  v_status text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF NOT COALESCE((SELECT s.enabled OR s.test_mode FROM public.coin_settings s WHERE s.id = 1), false) THEN
    RETURN jsonb_build_object('status', 'off');
  END IF;
  IF EXISTS (SELECT 1 FROM public.coin_referrals r WHERE r.referred_id = v_uid) THEN
    RETURN jsonb_build_object('status', 'already_linked');
  END IF;
  SELECT u.created_at INTO v_created FROM auth.users u WHERE u.id = v_uid;
  IF v_created IS NULL OR v_created < now() - interval '14 days' THEN
    RETURN jsonb_build_object('status', 'too_late');
  END IF;
  SELECT c.user_id INTO v_referrer FROM public.coin_referral_codes c WHERE c.code = upper(btrim(COALESCE(_code, '')));
  IF v_referrer IS NULL THEN RETURN jsonb_build_object('status', 'unknown_code'); END IF;
  IF v_referrer = v_uid THEN RETURN jsonb_build_object('status', 'own_code'); END IF;
  IF NOT private.coin_member_ok(v_referrer) OR NOT private.coin_member_ok(v_uid) THEN
    RETURN jsonb_build_object('status', 'not_allowed');
  END IF;

  INSERT INTO public.coin_referrals (referrer_id, referred_id) VALUES (v_referrer, v_uid)
  ON CONFLICT (referred_id) DO NOTHING RETURNING id INTO v_id;
  IF v_id IS NULL THEN RETURN jsonb_build_object('status', 'already_linked'); END IF;

  v_status := private.coin_referral_settle(v_id);
  RETURN jsonb_build_object('status', 'linked', 'referral', v_status);
END $$;
REVOKE ALL ON FUNCTION public.coin_referral_attach(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coin_referral_attach(text) TO authenticated;

-- ============ Member wallet ============
CREATE FUNCTION public.coin_member_overview() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_settings public.coin_settings;
  v_wallet public.coin_wallets;
  v_code text;
  v_ref record;
  v_profile_reward public.coin_activity_rewards;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF NOT private.coin_active_for(v_uid) THEN RETURN jsonb_build_object('active', false); END IF;
  SELECT * INTO v_settings FROM public.coin_settings s WHERE s.id = 1;

  -- Invite code, created on first use.
  SELECT c.code INTO v_code FROM public.coin_referral_codes c WHERE c.user_id = v_uid;
  WHILE v_code IS NULL LOOP
    BEGIN
      INSERT INTO public.coin_referral_codes (user_id, code)
      VALUES (v_uid, upper(substr(md5(gen_random_uuid()::text), 1, 8)))
      ON CONFLICT (user_id) DO NOTHING;
      SELECT c.code INTO v_code FROM public.coin_referral_codes c WHERE c.user_id = v_uid;
    EXCEPTION WHEN unique_violation THEN
      v_code := NULL;
    END;
  END LOOP;

  -- Settle referrals that became successful since the last visit.
  FOR v_ref IN
    SELECT r.id FROM public.coin_referrals r
    WHERE r.status = 'pending' AND (r.referrer_id = v_uid OR r.referred_id = v_uid)
    ORDER BY r.created_at LIMIT 25
  LOOP
    BEGIN
      PERFORM private.coin_referral_settle(v_ref.id);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'coin_member_overview: referral % not settled: %', v_ref.id, SQLERRM;
    END;
  END LOOP;

  SELECT * INTO v_wallet FROM public.coin_wallets w WHERE w.user_id = v_uid;
  SELECT * INTO v_profile_reward FROM public.coin_activity_rewards r WHERE r.key = 'profile_completed';

  RETURN jsonb_build_object(
    'active', true,
    'test_mode', NOT v_settings.enabled,
    'balance', COALESCE(v_wallet.balance, 0),
    'lifetime_earned', COALESCE(v_wallet.lifetime_earned, 0),
    'lifetime_spent', COALESCE(v_wallet.lifetime_spent, 0),
    'daily_coins', v_settings.daily_login_coins,
    'daily_available', v_settings.daily_login_coins > 0 AND private.coin_member_ok(v_uid) AND NOT EXISTS (
      SELECT 1 FROM public.coin_transactions t
      WHERE t.reference = 'daily:' || v_uid::text || ':' || ((now() AT TIME ZONE 'UTC')::date)::text),
    'referral_coins', v_settings.referral_coins,
    'referral_code', v_code,
    'referrals_pending', (SELECT count(*) FROM public.coin_referrals r WHERE r.referrer_id = v_uid AND r.status = 'pending'),
    'referrals_rewarded', (SELECT count(*) FROM public.coin_referrals r WHERE r.referrer_id = v_uid AND r.status = 'rewarded'),
    'profile_reward_coins', CASE WHEN v_profile_reward.enabled THEN v_profile_reward.coins ELSE 0 END,
    'profile_reward_available', COALESCE(v_profile_reward.enabled AND v_profile_reward.coins > 0, false) AND NOT EXISTS (
      SELECT 1 FROM public.coin_transactions t WHERE t.reference = 'activity:profile_completed:' || v_uid::text),
    'profile_complete', private.coin_profile_complete(v_uid),
    'has_approved_marriage_profile', EXISTS (
      SELECT 1 FROM public.marriage_profiles m WHERE m.user_id = v_uid AND m.status = 'approved'),
    'items', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', i.id, 'category', i.category, 'name', i.name, 'cost', i.cost,
        'duration_hours', i.duration_hours, 'icon', i.icon, 'effect', i.effect)
        ORDER BY i.category, i.sort_order, i.created_at)
      FROM public.coin_spend_items i
      WHERE i.enabled AND (i.category = 'gift' OR (i.effect IS NOT NULL AND i.duration_hours IS NOT NULL))), '[]'::jsonb),
    'entitlements', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('effect', e.effect, 'ends_at', e.ends_at) ORDER BY e.effect)
      FROM (
        SELECT x.effect, max(x.ends_at) AS ends_at FROM public.coin_entitlements x
        WHERE x.user_id = v_uid AND x.cancelled_at IS NULL AND x.ends_at > now()
        GROUP BY x.effect) e), '[]'::jsonb)
  );
END $$;
REVOKE ALL ON FUNCTION public.coin_member_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coin_member_overview() TO authenticated;

CREATE FUNCTION public.coin_claim_daily_login() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_coins integer;
  v_reference text;
  v_tx public.coin_transactions;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF NOT private.coin_active_for(v_uid) THEN
    RAISE EXCEPTION 'VIP Coins are switched off' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT private.coin_member_ok(v_uid) THEN
    RAISE EXCEPTION 'This account cannot earn coins' USING ERRCODE = 'check_violation';
  END IF;
  SELECT s.daily_login_coins INTO v_coins FROM public.coin_settings s WHERE s.id = 1;
  IF COALESCE(v_coins, 0) <= 0 THEN
    RAISE EXCEPTION 'There is no daily reward right now' USING ERRCODE = 'check_violation';
  END IF;
  v_reference := 'daily:' || v_uid::text || ':' || ((now() AT TIME ZONE 'UTC')::date)::text;
  BEGIN
    v_tx := private.coin_apply(v_uid, v_coins, 'daily_login', 'Daily login reward', v_reference, NULL);
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Today''s reward was already collected' USING ERRCODE = 'check_violation';
  END;
  RETURN jsonb_build_object('amount', v_tx.amount, 'balance', v_tx.balance_after);
END $$;
REVOKE ALL ON FUNCTION public.coin_claim_daily_login() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coin_claim_daily_login() TO authenticated;

CREATE FUNCTION public.coin_claim_profile_completed() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF NOT private.coin_active_for(v_uid) THEN
    RAISE EXCEPTION 'VIP Coins are switched off' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT private.coin_profile_complete(v_uid) THEN
    RAISE EXCEPTION 'Confirm your email and add your Age, Gender, Country and a photo first' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT private.coin_reward_activity(v_uid, 'profile_completed', v_uid::text) THEN
    RAISE EXCEPTION 'This reward is not available' USING ERRCODE = 'check_violation';
  END IF;
  RETURN jsonb_build_object('ok', true);
END $$;
REVOKE ALL ON FUNCTION public.coin_claim_profile_completed() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coin_claim_profile_completed() TO authenticated;

-- ============ Spending ============
-- A gift costs the sender coins; the recipient receives the gift, never coins.
CREATE FUNCTION public.coin_send_gift(_recipient uuid, _item uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_item public.coin_spend_items;
  v_tx public.coin_transactions;
  v_gift uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = 'insufficient_privilege'; END IF;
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
  IF EXISTS (SELECT 1 FROM public.user_blocks b
    WHERE (b.blocker_id = v_uid AND b.blocked_id = _recipient) OR (b.blocker_id = _recipient AND b.blocked_id = v_uid)) THEN
    RAISE EXCEPTION 'You cannot send a gift to this member' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO v_item FROM public.coin_spend_items i WHERE i.id = _item AND i.enabled AND i.category = 'gift';
  IF NOT FOUND THEN RAISE EXCEPTION 'This gift is not available' USING ERRCODE = 'check_violation'; END IF;

  v_tx := private.coin_apply(v_uid, -v_item.cost, 'spend', 'Gift: ' || v_item.name, NULL, v_uid);
  INSERT INTO public.coin_gifts (sender_id, recipient_id, spend_item_id, item_name, icon, cost, transaction_id)
  VALUES (v_uid, _recipient, v_item.id, v_item.name, v_item.icon, v_item.cost, v_tx.id)
  RETURNING id INTO v_gift;
  RETURN jsonb_build_object('gift_id', v_gift, 'balance', v_tx.balance_after);
END $$;
REVOKE ALL ON FUNCTION public.coin_send_gift(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coin_send_gift(uuid, uuid) TO authenticated;

-- Boosts and the VIP badge. Buying again adds time after the current one ends.
CREATE FUNCTION public.coin_buy_item(_item uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_item public.coin_spend_items;
  v_tx public.coin_transactions;
  v_start timestamptz;
  v_end timestamptz;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF NOT private.coin_active_for(v_uid) THEN
    RAISE EXCEPTION 'VIP Coins are switched off' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT private.coin_member_ok(v_uid) THEN
    RAISE EXCEPTION 'This account cannot use coins' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO v_item FROM public.coin_spend_items i
  WHERE i.id = _item AND i.enabled AND i.category IN ('boost', 'vip_feature')
    AND i.effect IS NOT NULL AND i.duration_hours IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'This item is not available' USING ERRCODE = 'check_violation'; END IF;
  IF v_item.effect = 'marriage_boost' AND NOT EXISTS (
    SELECT 1 FROM public.marriage_profiles m WHERE m.user_id = v_uid AND m.status = 'approved') THEN
    RAISE EXCEPTION 'A Marriage boost needs an approved Marriage Profile' USING ERRCODE = 'check_violation';
  END IF;

  v_tx := private.coin_apply(v_uid, -v_item.cost, 'spend', v_item.name, NULL, v_uid);
  SELECT GREATEST(now(), COALESCE(max(e.ends_at), now())) INTO v_start
  FROM public.coin_entitlements e
  WHERE e.user_id = v_uid AND e.effect = v_item.effect AND e.cancelled_at IS NULL;
  v_end := v_start + make_interval(hours => v_item.duration_hours);
  INSERT INTO public.coin_entitlements (user_id, effect, spend_item_id, item_name, cost, transaction_id, starts_at, ends_at)
  VALUES (v_uid, v_item.effect, v_item.id, v_item.name, v_item.cost, v_tx.id, v_start, v_end);
  RETURN jsonb_build_object('effect', v_item.effect, 'ends_at', v_end, 'balance', v_tx.balance_after);
END $$;
REVOKE ALL ON FUNCTION public.coin_buy_item(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coin_buy_item(uuid) TO authenticated;

-- ============ What everyone may see ============
-- Who currently has a boost or the VIP badge. Empty while coins are off;
-- in test mode only admins see them.
CREATE FUNCTION public.coin_public_perks() RETURNS TABLE (user_id uuid, effect text, marriage_profile_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT DISTINCT e.user_id, e.effect, m.id
  FROM public.coin_entitlements e
  LEFT JOIN public.marriage_profiles m ON m.user_id = e.user_id
  WHERE e.cancelled_at IS NULL AND e.starts_at <= now() AND e.ends_at > now()
    AND private.coin_active_for(auth.uid())
    AND private.coin_member_ok(e.user_id);
$$;
REVOKE ALL ON FUNCTION public.coin_public_perks() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.coin_public_perks() TO anon, authenticated;

-- Gifts a member has received, grouped by gift. Never shows who sent them.
CREATE FUNCTION public.coin_profile_gifts(_user_id uuid) RETURNS TABLE (item_name text, icon text, total bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT g.item_name, max(g.icon), count(*)
  FROM public.coin_gifts g
  WHERE g.recipient_id = _user_id AND private.coin_active_for(auth.uid())
  GROUP BY g.item_name
  ORDER BY count(*) DESC, g.item_name
  LIMIT 30;
$$;
REVOKE ALL ON FUNCTION public.coin_profile_gifts(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.coin_profile_gifts(uuid) TO anon, authenticated;

-- ============ Admin actions, each written to the admin activity log ============
CREATE FUNCTION public.coin_admin_reject_referral(_admin_id uuid, _referral_id uuid, _note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_ref public.coin_referrals;
BEGIN
  IF _admin_id IS NULL OR NOT private.has_role(_admin_id, 'admin') THEN
    RAISE EXCEPTION 'Forbidden: admin only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF _note IS NULL OR length(btrim(_note)) < 3 THEN
    RAISE EXCEPTION 'A reason is required' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO v_ref FROM public.coin_referrals r WHERE r.id = _referral_id FOR UPDATE;
  IF NOT FOUND OR v_ref.status <> 'pending' THEN
    RAISE EXCEPTION 'Only a pending referral can be rejected' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.coin_referrals r SET status = 'rejected', note = btrim(_note), decided_at = now() WHERE r.id = _referral_id;
  INSERT INTO public.admin_activity_logs (admin_id, action, target_type, target_id, details)
  VALUES (_admin_id, 'coin_referral_reject', 'user', v_ref.referrer_id::text,
    jsonb_build_object('referral_id', _referral_id, 'referred_id', v_ref.referred_id, 'reason', btrim(_note)));
END $$;
REVOKE ALL ON FUNCTION public.coin_admin_reject_referral(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.coin_admin_reject_referral(uuid, uuid, text) TO service_role;

-- Ends a boost or badge early. Coins are not returned automatically.
CREATE FUNCTION public.coin_admin_cancel_entitlement(_admin_id uuid, _entitlement_id uuid, _reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_ent public.coin_entitlements;
BEGIN
  IF _admin_id IS NULL OR NOT private.has_role(_admin_id, 'admin') THEN
    RAISE EXCEPTION 'Forbidden: admin only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF _reason IS NULL OR length(btrim(_reason)) < 3 THEN
    RAISE EXCEPTION 'A reason is required' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO v_ent FROM public.coin_entitlements e WHERE e.id = _entitlement_id FOR UPDATE;
  IF NOT FOUND OR v_ent.cancelled_at IS NOT NULL OR v_ent.ends_at <= now() THEN
    RAISE EXCEPTION 'Only an active or upcoming item can be cancelled' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.coin_entitlements e SET cancelled_at = now(), cancelled_by = _admin_id WHERE e.id = _entitlement_id;
  INSERT INTO public.admin_activity_logs (admin_id, action, target_type, target_id, details)
  VALUES (_admin_id, 'coin_entitlement_cancel', 'user', v_ent.user_id::text,
    jsonb_build_object('entitlement_id', _entitlement_id, 'effect', v_ent.effect, 'item', v_ent.item_name, 'reason', btrim(_reason)));
END $$;
REVOKE ALL ON FUNCTION public.coin_admin_cancel_entitlement(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.coin_admin_cancel_entitlement(uuid, uuid, text) TO service_role;