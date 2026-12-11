-- Restores today's sending behaviour. Messages and files are never altered.

DROP TRIGGER IF EXISTS messages_enforce_send_rules ON public.messages;
DROP FUNCTION IF EXISTS private.enforce_message_send_rules();

DROP POLICY IF EXISTS "message-media users upload own folder" ON storage.objects;
CREATE POLICY "message-media users upload own folder"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'message-media'
    AND (storage.foldername(name))[1] = (auth.uid())::text
  );

DROP POLICY IF EXISTS "message-media uploader update" ON storage.objects;
CREATE POLICY "message-media uploader update"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'message-media'
         AND (storage.foldername(name))[1] = (auth.uid())::text)
  WITH CHECK (bucket_id = 'message-media'
              AND (storage.foldername(name))[1] = (auth.uid())::text);

DROP POLICY IF EXISTS "Users confirm own adult status" ON public.adult_confirmations;
REVOKE EXECUTE ON FUNCTION private.message_media_path_checked(text) FROM authenticated;

COMMENT ON TABLE public.message_media_checks IS 'DEPRECATED: rolled back';
COMMENT ON TABLE public.adult_confirmations  IS 'DEPRECATED: rolled back';
