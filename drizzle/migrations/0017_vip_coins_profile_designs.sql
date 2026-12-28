-- Premium profile cosmetics: catalogue, ownership, and atomic coin purchases.
-- No production migration is applied by this file.
CREATE TABLE public.coin_profile_designs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  design_type text NOT NULL CHECK (design_type IN ('frame','cover','decoration')),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  description text,
  asset_url text NOT NULL CHECK (length(btrim(asset_url)) BETWEEN 1 AND 2048),
  preview_url text,
  cost integer NOT NULL CHECK (cost BETWEEN 1 AND 10000000),
  enabled boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 9999),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX coin_profile_designs_catalogue_idx
  ON public.coin_profile_designs (design_type, enabled, sort_order, created_at);

CREATE TABLE public.coin_profile_design_ownership (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  design_id uuid NOT NULL REFERENCES public.coin_profile_designs(id) ON DELETE RESTRICT,
  transaction_id uuid NOT NULL REFERENCES public.coin_transactions(id) ON DELETE RESTRICT,
  purchased_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, design_id)
);
CREATE INDEX coin_profile_design_ownership_user_idx
  ON public.coin_profile_design_ownership (user_id, purchased_at DESC);

CREATE TABLE public.coin_profile_design_active (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  design_type text NOT NULL CHECK (design_type IN ('frame','cover','decoration')),
  design_id uuid NOT NULL REFERENCES public.coin_profile_designs(id) ON DELETE RESTRICT,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, design_type),
  FOREIGN KEY (user_id, design_id) REFERENCES public.coin_profile_design_ownership(user_id, design_id) ON DELETE CASCADE
);

ALTER TABLE public.coin_profile_designs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coin_profile_design_ownership ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coin_profile_design_active ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.coin_profile_designs, public.coin_profile_design_ownership, public.coin_profile_design_active
  FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.coin_profile_designs TO service_role;
GRANT SELECT ON public.coin_profile_design_ownership, public.coin_profile_design_active TO service_role;
GRANT SELECT ON public.coin_profile_designs TO anon, authenticated;
GRANT SELECT ON public.coin_profile_design_ownership, public.coin_profile_design_active TO authenticated;

-- Visitors cannot run the admin check, so they get their own policy with only
-- the public condition; signed-in members get the admin exception.
CREATE POLICY "Enabled profile designs are public" ON public.coin_profile_designs
  FOR SELECT TO anon USING (enabled);
CREATE POLICY "Members read enabled designs, admins read all" ON public.coin_profile_designs
  FOR SELECT TO authenticated USING (enabled OR (select private.is_admin()));
CREATE POLICY "Members read own design ownership" ON public.coin_profile_design_ownership
  FOR SELECT TO authenticated USING (user_id = (select auth.uid()) OR (select private.is_admin()));
CREATE POLICY "Active designs are public" ON public.coin_profile_design_active
  FOR SELECT TO anon, authenticated USING (true);

-- Purchases are charged and recorded in the same transaction. Duplicate
-- purchases are rejected rather than charging twice.
CREATE FUNCTION public.coin_buy_profile_design(_design uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_design public.coin_profile_designs;
  v_tx public.coin_transactions;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF NOT private.coin_active_for(v_uid) OR NOT private.coin_member_ok(v_uid) THEN
    RAISE EXCEPTION 'VIP Coins are not available for this account' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO v_design FROM public.coin_profile_designs d
    WHERE d.id = _design AND d.enabled FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This design is not available' USING ERRCODE = 'check_violation'; END IF;
  IF EXISTS (SELECT 1 FROM public.coin_profile_design_ownership o WHERE o.user_id = v_uid AND o.design_id = _design) THEN
    RAISE EXCEPTION 'You already own this design' USING ERRCODE = 'unique_violation';
  END IF;
  v_tx := private.coin_apply(v_uid, -v_design.cost, 'spend', 'Profile design: ' || v_design.name, NULL, v_uid);
  INSERT INTO public.coin_profile_design_ownership (user_id, design_id, transaction_id)
    VALUES (v_uid, v_design.id, v_tx.id);
  RETURN jsonb_build_object('design_id', v_design.id, 'balance', v_tx.balance_after);
END $$;
REVOKE ALL ON FUNCTION public.coin_buy_profile_design(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coin_buy_profile_design(uuid) TO authenticated;

-- Only an owned design can be activated; one active item per design type.
CREATE FUNCTION public.coin_activate_profile_design(_design uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_design public.coin_profile_designs;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = 'insufficient_privilege'; END IF;
  SELECT d.* INTO v_design
    FROM public.coin_profile_designs d
    JOIN public.coin_profile_design_ownership o ON o.design_id = d.id AND o.user_id = v_uid
    WHERE d.id = _design AND d.enabled;
  IF NOT FOUND THEN RAISE EXCEPTION 'You do not own this available design' USING ERRCODE = 'check_violation'; END IF;
  INSERT INTO public.coin_profile_design_active (user_id, design_type, design_id, updated_at)
    VALUES (v_uid, v_design.design_type, v_design.id, now())
  ON CONFLICT (user_id, design_type) DO UPDATE
    SET design_id = EXCLUDED.design_id, updated_at = now();
  RETURN jsonb_build_object('design_id', v_design.id, 'design_type', v_design.design_type);
END $$;
REVOKE ALL ON FUNCTION public.coin_activate_profile_design(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coin_activate_profile_design(uuid) TO authenticated;

CREATE FUNCTION public.coin_public_profile_designs(_user_id uuid)
RETURNS TABLE (design_type text, asset_url text, name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT d.design_type, d.asset_url, d.name
  FROM public.coin_profile_design_active a
  JOIN public.coin_profile_designs d ON d.id = a.design_id
  WHERE a.user_id = _user_id AND d.enabled;
$$;
REVOKE ALL ON FUNCTION public.coin_public_profile_designs(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.coin_public_profile_designs(uuid) TO anon, authenticated;


-- Member catalogue: public item metadata plus the signed-in member's ownership
-- and active state. No balance or other member's ownership is exposed.
CREATE FUNCTION public.coin_member_profile_designs()
RETURNS TABLE (
  id uuid, design_type text, name text, description text,
  asset_url text, preview_url text, cost integer, owned boolean, active boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT d.id, d.design_type, d.name, d.description, d.asset_url, d.preview_url,
         d.cost,
         EXISTS (SELECT 1 FROM public.coin_profile_design_ownership o
                 WHERE o.user_id = auth.uid() AND o.design_id = d.id),
         EXISTS (SELECT 1 FROM public.coin_profile_design_active a
                 WHERE a.user_id = auth.uid() AND a.design_id = d.id)
  FROM public.coin_profile_designs d
  WHERE d.enabled
  ORDER BY d.design_type, d.sort_order, d.created_at;
$$;
REVOKE ALL ON FUNCTION public.coin_member_profile_designs() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.coin_member_profile_designs() TO authenticated;
