DROP POLICY IF EXISTS "Users create message reports" ON public.message_reports;
CREATE POLICY "Users create message reports"
  ON public.message_reports FOR INSERT TO authenticated
  WITH CHECK (
    reporter_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.messages m
      WHERE m.id = message_reports.message_id
        AND (m.sender_id = (SELECT auth.uid()) OR m.recipient_id = (SELECT auth.uid()))
    )
  );

CREATE INDEX IF NOT EXISTS message_reports_message_id_idx ON public.message_reports (message_id);

ALTER TABLE public.message_media_checks DROP CONSTRAINT message_media_checks_kind_check;
ALTER TABLE public.message_media_checks
  ADD CONSTRAINT message_media_checks_kind_check
  CHECK (kind = ANY (ARRAY['image'::text, 'video'::text, 'audio'::text, 'file'::text]));