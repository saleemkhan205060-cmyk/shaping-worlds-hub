ALTER TABLE public.profile_about ADD COLUMN IF NOT EXISTS age integer;

ALTER TABLE public.profile_about
  ADD CONSTRAINT profile_about_age_range CHECK (age IS NULL OR age BETWEEN 18 AND 100);

COMMENT ON COLUMN public.profile_about.age IS 'Member age (18-100). Set at sign-up and in Edit Profile; marriage_profiles.age belongs to the opt-in Marriage Profile.';

UPDATE public.profile_about pa
SET age = mp.age
FROM public.marriage_profiles mp
WHERE mp.user_id = pa.user_id
  AND pa.age IS NULL
  AND mp.age BETWEEN 18 AND 100;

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
    age
FROM public.profile_about;

-- Pure check of the sign-up details a new account sends.
CREATE OR REPLACE FUNCTION public.signup_profile_basics(_meta jsonb)
RETURNS TABLE(age integer, gender text, country text)
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $function$
  SELECT
    CASE
      WHEN (_meta->>'age') ~ '^[0-9]{1,3}$' AND (_meta->>'age')::integer BETWEEN 18 AND 100
        THEN (_meta->>'age')::integer
    END,
    CASE WHEN (_meta->>'gender') IN ('Male', 'Female') THEN _meta->>'gender' ELSE '' END,
    left(btrim(regexp_replace(coalesce(_meta->>'country', ''), '[[:cntrl:]]', '', 'g')), 80);
$function$;

REVOKE EXECUTE ON FUNCTION public.signup_profile_basics(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.signup_profile_basics(jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_basics record;
BEGIN
  INSERT INTO public.profiles (id, display_name, avatar_url)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'display_name', NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    NEW.raw_user_meta_data->>'avatar_url'
  );

  -- Copy the sign-up Age, Gender and Country into the profile details.
  -- A problem here must never stop the account from being created.
  BEGIN
    SELECT * INTO v_basics
    FROM public.signup_profile_basics(COALESCE(NEW.raw_user_meta_data, '{}'::jsonb));

    IF v_basics.age IS NOT NULL OR v_basics.gender <> '' OR v_basics.country <> '' THEN
      INSERT INTO public.profile_about (user_id, age, gender, country)
      VALUES (NEW.id, v_basics.age, v_basics.gender, v_basics.country)
      ON CONFLICT (user_id) DO NOTHING;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'handle_new_user: sign-up profile details not saved for %: %', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END;
$function$;