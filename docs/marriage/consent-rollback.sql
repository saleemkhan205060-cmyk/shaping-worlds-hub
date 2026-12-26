-- Reverses the Marriage Profile consent rule (migration 0011).
-- Apply only on the owner's request: without it, any save can again create
-- a Marriage Profile that is approved straight away.
DROP TRIGGER IF EXISTS marriage_profiles_consent_guard ON public.marriage_profiles;
DROP FUNCTION IF EXISTS public.marriage_profiles_consent_guard();
ALTER TABLE public.marriage_profiles ALTER COLUMN status SET DEFAULT 'approved';
-- The consented_at column and the profile_about city / living_in / religion
-- columns stay: they hold members' data.
