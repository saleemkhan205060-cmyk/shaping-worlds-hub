-- 1. Normal profile details hold City, Living In and Religion, so saving
--    Edit Profile no longer needs a Marriage Profile row.
ALTER TABLE public.profile_about
  ADD COLUMN IF NOT EXISTS city text,
  ADD COLUMN IF NOT EXISTS living_in text,
  ADD COLUMN IF NOT EXISTS religion text;

COMMENT ON COLUMN public.profile_about.city IS 'Edit Profile city. NULL = never saved here (older value may sit on marriage_profiles).';
COMMENT ON COLUMN public.profile_about.living_in IS 'Edit Profile "living in". NULL = never saved here.';
COMMENT ON COLUMN public.profile_about.religion IS 'Edit Profile religion. NULL = never saved here.';

CREATE OR REPLACE VIEW public.profile_about_public
WITH (security_invoker = off) AS
SELECT user_id,
    user_name,
    gender,
    dob,
    profession,
    education,
    country,
    marital_status,
    languages,
    website,
    CASE WHEN email_private THEN ''::text ELSE email END AS email,
    email_private,
    CASE WHEN mobile_private THEN ''::text ELSE mobile END AS mobile,
    mobile_private,
    is_public,
    created_at,
    updated_at,
    age,
    city,
    living_in,
    religion
FROM public.profile_about;

-- 2. Marriage Profiles: explicit consent, always pending first.
ALTER TABLE public.marriage_profiles
  ADD COLUMN IF NOT EXISTS consented_at timestamptz;

COMMENT ON COLUMN public.marriage_profiles.consented_at IS
  'When the member explicitly agreed to create and submit this Marriage Profile. NULL only on profiles created before consent was recorded.';

ALTER TABLE public.marriage_profiles ALTER COLUMN status SET DEFAULT 'pending';

CREATE OR REPLACE FUNCTION public.marriage_profiles_consent_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  is_staff boolean := (auth.uid() IS NULL) OR private.is_admin();
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- An upsert for a member who already has a profile becomes an UPDATE;
    -- let it through untouched so the UPDATE rules below decide.
    IF EXISTS (SELECT 1 FROM public.marriage_profiles mp WHERE mp.user_id = NEW.user_id) THEN
      RETURN NEW;
    END IF;

    IF NEW.consented_at IS NULL THEN
      IF is_staff THEN
        RAISE EXCEPTION 'A Marriage Profile needs the member''s explicit consent'
          USING ERRCODE = 'check_violation';
      END IF;
      -- No consent, no profile. Skipped quietly so older app versions that
      -- still send a Marriage Profile with every Edit Profile save keep
      -- saving the normal profile without creating one.
      RETURN NULL;
    END IF;

    NEW.consented_at := now();
    NEW.status := 'pending';
    RETURN NEW;
  END IF;

  -- UPDATE
  IF NOT is_staff THEN
    NEW.status := OLD.status;
    IF OLD.consented_at IS NOT NULL THEN
      NEW.consented_at := OLD.consented_at;
    ELSIF NEW.consented_at IS NOT NULL THEN
      NEW.consented_at := now();
    END IF;
  END IF;
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION public.marriage_profiles_consent_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS marriage_profiles_consent_guard ON public.marriage_profiles;
CREATE TRIGGER marriage_profiles_consent_guard
  BEFORE INSERT OR UPDATE ON public.marriage_profiles
  FOR EACH ROW EXECUTE FUNCTION public.marriage_profiles_consent_guard();