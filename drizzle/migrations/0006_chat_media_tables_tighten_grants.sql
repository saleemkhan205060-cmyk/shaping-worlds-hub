REVOKE ALL ON public.message_media_checks FROM anon;
REVOKE ALL ON public.adult_confirmations  FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.message_media_checks FROM authenticated;
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.adult_confirmations FROM authenticated;