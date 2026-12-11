CREATE TABLE public.message_media_checks (
  path           text PRIMARY KEY,
  uploader_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind           text NOT NULL CHECK (kind IN ('image','video')),
  sensitive      boolean NOT NULL DEFAULT false,
  object_id      uuid NOT NULL,
  object_version text,
  checked_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX message_media_checks_uploader_idx
  ON public.message_media_checks (uploader_id);

GRANT SELECT ON public.message_media_checks TO authenticated;
GRANT ALL    ON public.message_media_checks TO service_role;
ALTER TABLE public.message_media_checks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Participants read media checks"
  ON public.message_media_checks FOR SELECT TO authenticated
  USING (
    uploader_id = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.messages m
      WHERE m.content = 'mm://' || message_media_checks.path
        AND (m.sender_id = (SELECT auth.uid())
             OR m.recipient_id = (SELECT auth.uid()))
    )
  );

CREATE TABLE public.adult_confirmations (
  user_id       uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  date_of_birth date NOT NULL,
  confirmed_at  timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.adult_confirmations TO authenticated;
GRANT ALL            ON public.adult_confirmations TO service_role;
ALTER TABLE public.adult_confirmations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read own adult confirmation"
  ON public.adult_confirmations FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY "Users confirm own adult status"
  ON public.adult_confirmations FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND date_of_birth <= (CURRENT_DATE - INTERVAL '18 years')::date
  );

CREATE OR REPLACE FUNCTION private.message_media_path_checked(_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.message_media_checks c WHERE c.path = _name);
$$;

CREATE OR REPLACE FUNCTION private.is_confirmed_adult(_uid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.adult_confirmations a WHERE a.user_id = _uid);
$$;

REVOKE ALL ON FUNCTION private.message_media_path_checked(text),
                       private.is_confirmed_adult(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.message_media_path_checked(text) TO authenticated;
GRANT EXECUTE ON FUNCTION private.message_media_path_checked(text),
                          private.is_confirmed_adult(uuid) TO service_role;