DROP POLICY IF EXISTS "Active designs are public" ON public.coin_profile_design_active;

REVOKE SELECT ON public.coin_profile_design_active FROM anon;

CREATE POLICY "Members read their own active designs" ON public.coin_profile_design_active
  FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT private.is_admin()));