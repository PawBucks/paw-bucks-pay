CREATE OR REPLACE FUNCTION public.get_pet_social_profile(p_pet_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
 SELECT jsonb_build_object('id',p.id,'name',p.name,'photo_url',p.photo_url,'type',p.type,'breed',p.breed,
 'age', CASE WHEN p.birthday IS NOT NULL AND p.birthday <= (now() AT TIME ZONE 'America/New_York')::date THEN
 CASE WHEN extract(year FROM age((now() AT TIME ZONE 'America/New_York')::date,p.birthday)) < 1 THEN 'Under a year old'
 ELSE extract(year FROM age((now() AT TIME ZONE 'America/New_York')::date,p.birthday))::int::text || CASE WHEN extract(year FROM age((now() AT TIME ZONE 'America/New_York')::date,p.birthday)) = 1 THEN ' year old' ELSE ' years old' END END
 ELSE p.age_estimate END,'personality_type',p.personality_type,'is_owner',p.user_id=auth.uid())
 FROM public.pet_profiles p
 JOIN public.profiles owner ON owner.id=p.user_id
 JOIN public.profiles viewer ON viewer.id=auth.uid()
 WHERE p.id=p_pet_id AND auth.uid() IS NOT NULL
 AND NOT coalesce(owner.is_banned,false) AND NOT coalesce(viewer.is_banned,false)
 AND NOT EXISTS(SELECT 1 FROM public.community_blocks b WHERE (b.blocker_id=auth.uid() AND b.blocked_id=p.user_id) OR (b.blocker_id=p.user_id AND b.blocked_id=auth.uid()));
$$;
REVOKE ALL ON FUNCTION public.get_pet_social_profile(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_pet_social_profile(uuid) TO authenticated, service_role;