CREATE TABLE public.pet_follows (
  follower_id uuid NOT NULL,
  pet_id uuid NOT NULL REFERENCES public.pet_profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (follower_id, pet_id)
);
CREATE INDEX pet_follows_pet_id_idx ON public.pet_follows (pet_id);

GRANT SELECT, INSERT, DELETE ON public.pet_follows TO authenticated;
GRANT ALL ON public.pet_follows TO service_role;

ALTER TABLE public.pet_follows ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members read their own follows" ON public.pet_follows
  FOR SELECT TO authenticated USING (follower_id = (SELECT auth.uid()));

CREATE POLICY "Members follow pets seen in the Community" ON public.pet_follows
  FOR INSERT TO authenticated WITH CHECK (
    follower_id = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.community_posts p WHERE p.pet_id = pet_follows.pet_id AND p.is_hidden = false)
    AND NOT EXISTS (SELECT 1 FROM public.pet_profiles o WHERE o.id = pet_follows.pet_id AND o.user_id = (SELECT auth.uid()))
  );

CREATE POLICY "Members unfollow" ON public.pet_follows
  FOR DELETE TO authenticated USING (follower_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public.pet_follow_stats(p_pet_id uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN NULL ELSE jsonb_build_object(
    'followers', (SELECT count(*) FROM public.pet_follows f WHERE f.pet_id = p_pet_id),
    'following', (SELECT count(*) FROM public.pet_follows f JOIN public.pet_profiles o ON o.user_id = f.follower_id WHERE o.id = p_pet_id),
    'is_following', EXISTS (SELECT 1 FROM public.pet_follows f WHERE f.pet_id = p_pet_id AND f.follower_id = auth.uid())
  ) END;
$$;
REVOKE ALL ON FUNCTION public.pet_follow_stats(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pet_follow_stats(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.community_following_feed()
RETURNS SETOF public.community_posts
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public
AS $$
  SELECT p.* FROM public.community_posts p
  JOIN public.pet_follows f ON f.pet_id = p.pet_id
  WHERE f.follower_id = auth.uid();
$$;
REVOKE ALL ON FUNCTION public.community_following_feed() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.community_following_feed() TO authenticated, service_role;