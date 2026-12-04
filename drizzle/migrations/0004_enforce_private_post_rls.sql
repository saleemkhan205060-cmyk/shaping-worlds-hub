CREATE OR REPLACE FUNCTION private.can_view_post(_post_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'private'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.posts p
    WHERE p.id = _post_id
      AND (
        (p.is_private = false AND p.is_hidden IS NOT TRUE)
        OR p.user_id = (SELECT auth.uid())
      )
  )
$function$;

GRANT EXECUTE ON FUNCTION private.can_view_post(uuid) TO anon, authenticated, service_role;

-- public.posts: restrict SELECT to public non-hidden posts or the post owner
DROP POLICY IF EXISTS "Admins manage all posts" ON public.posts;
DROP POLICY IF EXISTS "Public posts are viewable by everyone" ON public.posts;

CREATE POLICY "Public posts are viewable by everyone"
ON public.posts
FOR SELECT
TO anon, authenticated
USING (
  (is_private = false AND is_hidden IS NOT TRUE)
  OR ((SELECT auth.uid()) = user_id)
);

-- public.post_comments: enforce parent post visibility on SELECT and INSERT
DROP POLICY IF EXISTS "Admins manage all comments" ON public.post_comments;
DROP POLICY IF EXISTS "Comments are viewable by everyone" ON public.post_comments;
DROP POLICY IF EXISTS "Users comment as themselves" ON public.post_comments;

CREATE POLICY "Comments are viewable by everyone"
ON public.post_comments
FOR SELECT
TO anon, authenticated
USING (
  private.can_view_post(post_id)
  AND ((is_hidden IS NOT TRUE) OR ((SELECT auth.uid()) = user_id))
);

CREATE POLICY "Users comment as themselves"
ON public.post_comments
FOR INSERT
TO authenticated
WITH CHECK (
  ((SELECT auth.uid()) = user_id)
  AND private.can_view_post(post_id)
);

-- public.post_likes: remove admin SELECT bypass and enforce post visibility on INSERT
DROP POLICY IF EXISTS "Admins view all likes" ON public.post_likes;
DROP POLICY IF EXISTS "Users like as themselves" ON public.post_likes;

CREATE POLICY "Users like as themselves"
ON public.post_likes
FOR INSERT
TO authenticated
WITH CHECK (
  ((SELECT auth.uid()) = user_id)
  AND private.can_view_post(post_id)
);

-- public.post_shares: enforce post visibility on INSERT
DROP POLICY IF EXISTS "Users can insert their own shares" ON public.post_shares;

CREATE POLICY "Users can insert their own shares"
ON public.post_shares
FOR INSERT
TO authenticated
WITH CHECK (
  ((SELECT auth.uid()) = user_id)
  AND private.can_view_post(post_id)
);