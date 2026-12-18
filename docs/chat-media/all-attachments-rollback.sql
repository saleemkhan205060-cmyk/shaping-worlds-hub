-- Puts back the send rule that requires a passed check for photos and videos only.
-- Messages and files are never altered.

CREATE OR REPLACE FUNCTION private.enforce_message_send_rules()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_path      text;
  v_file      text;
  v_ext       text;
  v_is_audio  boolean;
  v_is_visual boolean;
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

    -- Same rule the chat uses to decide photo / video / voice / document
    -- (src/lib/chat-media-policy.ts: chatAttachmentDisplayKind).
    v_file := lower(regexp_replace(v_path, '^.*/', ''));
    v_ext  := coalesce(substring(v_file from '\.([^.]+)$'), '');
    v_is_audio  := v_file LIKE 'voice-%'
                   OR v_ext IN ('mp3','wav','m4a','ogg','oga','weba');
    v_is_visual := v_ext IN ('png','jpg','jpeg','gif','webp','avif')
                   OR (NOT v_is_audio AND v_ext IN ('mp4','webm','mov','m4v'));

    IF v_is_visual THEN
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
    END IF;
  END IF;

  RETURN NEW;
END $$;
