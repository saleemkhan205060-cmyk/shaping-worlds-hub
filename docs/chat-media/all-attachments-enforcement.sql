-- Private chat: require a passed check for EVERY attachment, not only photos
-- and videos. NOT APPLIED YET.
--
-- Apply ONLY after the app version that checks voice notes and documents is
-- published on the website AND the matching Android build is in users' hands:
-- preview and the published app share one database, and older app versions
-- write no pass record for voice notes and documents, so they could no longer
-- send them. all-attachments-rollback.sql restores today's rule.

CREATE OR REPLACE FUNCTION private.enforce_message_send_rules()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_path      text;
  v_check     public.message_media_checks%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.content IS NOT DISTINCT FROM OLD.content THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' AND EXISTS (
    SELECT 1 FROM public.user_blocks b
    WHERE (b.blocker_id = NEW.recipient_id AND b.blocked_id = NEW.sender_id)
       OR (b.blocker_id = NEW.sender_id   AND b.blocked_id = NEW.recipient_id)
  ) THEN
    RAISE EXCEPTION 'You cannot message this user' USING ERRCODE = '42501';
  END IF;

  IF left(NEW.content, 5) = 'mm://' THEN
    v_path := substr(NEW.content, 6);

    IF split_part(v_path, '/', 1) <> NEW.sender_id::text THEN
      RAISE EXCEPTION 'Attachment does not belong to the sender' USING ERRCODE = '42501';
    END IF;

    -- Every attachment (photo, video, voice note, document) needs a passed
    -- check for the exact stored file. The check reads the file's real
    -- bytes, so a photo or video renamed as a document has no pass.
    BEGIN
      SELECT c.* INTO v_check
      FROM public.message_media_checks c
      JOIN storage.objects o
        ON o.bucket_id = 'message-media'
       AND o.name = c.path
       AND o.id = c.object_id
       AND o.version IS NOT DISTINCT FROM c.object_version
      WHERE c.path = v_path AND c.uploader_id = NEW.sender_id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'This file has not passed the safety check' USING ERRCODE = '42501';
      END IF;

      IF v_check.sensitive AND NOT (
        private.is_confirmed_adult(NEW.sender_id)
        AND private.is_confirmed_adult(NEW.recipient_id)
      ) THEN
        RAISE EXCEPTION 'Sensitive media requires both users to confirm 18+' USING ERRCODE = '42501';
      END IF;
    END;
  END IF;

  RETURN NEW;
END $$;
