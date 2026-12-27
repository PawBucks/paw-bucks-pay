CREATE OR REPLACE FUNCTION public.pet_followers(p_pet_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'follower_id', f.follower_id,
        'full_name', follower.full_name,
        'avatar_url', follower.avatar_url,
        'user_type', follower.user_type,
        'followed_at', f.created_at
      ) ORDER BY f.created_at DESC, f.follower_id
    ),
    '[]'::jsonb
  )
  FROM public.pet_profiles pet
  JOIN public.profiles owner ON owner.id = pet.user_id
  JOIN public.pet_follows f ON f.pet_id = pet.id
  JOIN public.profiles follower ON follower.id = f.follower_id
  WHERE pet.id = p_pet_id
    AND auth.uid() IS NOT NULL
    AND pet.user_id = auth.uid()
    AND NOT coalesce(owner.is_banned, false)
    AND NOT coalesce(follower.is_banned, false)
    AND NOT EXISTS (
      SELECT 1
      FROM public.community_blocks b
      WHERE (b.blocker_id = auth.uid() AND b.blocked_id = f.follower_id)
         OR (b.blocker_id = f.follower_id AND b.blocked_id = auth.uid())
    );
$function$;

REVOKE EXECUTE ON FUNCTION public.pet_followers(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pet_followers(uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.pet_followers(uuid) IS 'Owner-only follower display details; excludes banned accounts and symmetric community blocks, and never returns contact details.';