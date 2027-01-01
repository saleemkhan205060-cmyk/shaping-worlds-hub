-- Associate photo Roses with the exact photo post and expose safe public counts.
ALTER TABLE public.coin_gifts
  ADD COLUMN post_id uuid REFERENCES public.posts(id) ON DELETE CASCADE;
CREATE INDEX coin_gifts_post_id_idx ON public.coin_gifts (post_id, created_at DESC)
  WHERE post_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.coin_send_photo_rose(
  _recipient uuid, _item uuid, _request_id uuid, _post uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_gift jsonb;
BEGIN
  IF _post IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.posts p
    WHERE p.id = _post AND p.user_id = _recipient
      AND p.media_type = 'image' AND p.media_url IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Photo post not found' USING ERRCODE = 'check_violation';
  END IF;
  v_gift := public.coin_send_gift_once(_recipient, _item, _request_id);
  UPDATE public.coin_gifts
  SET post_id = _post
  WHERE id = (v_gift->>'gift_id')::uuid
    AND recipient_id = _recipient
    AND (post_id IS NULL OR post_id = _post);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This Rose gift is already linked to another post'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN v_gift;
END $$;
REVOKE ALL ON FUNCTION public.coin_send_photo_rose(uuid, uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coin_send_photo_rose(uuid, uuid, uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.coin_photo_rose_counts(_post_ids uuid[])
RETURNS TABLE(post_id uuid, rose_count bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT g.post_id, count(*)::bigint
  FROM public.coin_gifts g
  JOIN public.posts p ON p.id = g.post_id
  WHERE g.post_id = ANY(COALESCE(_post_ids, ARRAY[]::uuid[]))
    AND g.item_name = 'Photo Rose'
    AND (p.is_private = false OR p.user_id = auth.uid())
  GROUP BY g.post_id
$$;
REVOKE ALL ON FUNCTION public.coin_photo_rose_counts(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coin_photo_rose_counts(uuid[]) TO authenticated;
