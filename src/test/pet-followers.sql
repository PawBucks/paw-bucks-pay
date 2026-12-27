-- Database integration regression: run as a privileged database test session.
-- Uses one existing follow; all temporary bans and blocks roll back.
BEGIN;
DO $tests$
DECLARE
  pet uuid;
  owner_id uuid;
  follower_id uuid;
  result jsonb;
  expected jsonb;
BEGIN
  SELECT f.pet_id, p.user_id, f.follower_id,
    jsonb_build_object('follower_id', f.follower_id, 'full_name', u.full_name,
      'avatar_url', u.avatar_url, 'user_type', u.user_type, 'followed_at', f.created_at)
  INTO pet, owner_id, follower_id, expected
  FROM public.pet_follows f
  JOIN public.pet_profiles p ON p.id = f.pet_id
  JOIN public.profiles o ON o.id = p.user_id
  JOIN public.profiles u ON u.id = f.follower_id
  WHERE NOT coalesce(o.is_banned, false) AND NOT coalesce(u.is_banned, false)
    AND NOT EXISTS (SELECT 1 FROM public.community_blocks b
      WHERE (b.blocker_id = p.user_id AND b.blocked_id = f.follower_id)
        OR (b.blocker_id = f.follower_id AND b.blocked_id = p.user_id))
  ORDER BY f.created_at DESC, f.follower_id
  LIMIT 1;
  IF pet IS NULL THEN RAISE EXCEPTION 'Test requires an eligible existing follow'; END IF;

  IF has_function_privilege('anon', 'public.pet_followers(uuid)', 'EXECUTE')
    OR NOT has_function_privilege('authenticated', 'public.pet_followers(uuid)', 'EXECUTE')
    OR NOT has_function_privilege('service_role', 'public.pet_followers(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Incorrect execute grants';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p,
    LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    WHERE p.oid = 'public.pet_followers(uuid)'::regprocedure
      AND a.grantee = 0 AND a.privilege_type = 'EXECUTE') THEN
    RAISE EXCEPTION 'PUBLIC must not have execute';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', owner_id::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  result := public.pet_followers(pet);
  IF jsonb_typeof(result) <> 'array' OR NOT result @> jsonb_build_array(expected) THEN
    RAISE EXCEPTION 'Owner must receive exact saved follower display details';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(result) e
    WHERE (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(e) k)
      <> ARRAY['avatar_url', 'followed_at', 'follower_id', 'full_name', 'user_type']) THEN
    RAISE EXCEPTION 'Follower output must contain exactly five allowlisted fields';
  END IF;
  IF public.pet_followers(NULL) <> '[]'::jsonb
    OR public.pet_followers('00000000-0000-0000-0000-000000000000') <> '[]'::jsonb THEN
    RAISE EXCEPTION 'Missing pets must return an empty array';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', follower_id::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', follower_id, 'role', 'authenticated')::text, true);
  IF public.pet_followers(pet) <> '[]'::jsonb THEN
    RAISE EXCEPTION 'Non-owner must not see follower identities';
  END IF;

  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '{}', true);
  IF public.pet_followers(pet) <> '[]'::jsonb THEN
    RAISE EXCEPTION 'No caller identity must return an empty array';
  END IF;
  UPDATE public.profiles SET is_banned = true WHERE id = owner_id;
  PERFORM set_config('request.jwt.claim.sub', owner_id::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
  IF public.pet_followers(pet) <> '[]'::jsonb THEN
    RAISE EXCEPTION 'Banned owner must receive an empty array';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '{}', true);
  UPDATE public.profiles SET is_banned = false WHERE id = owner_id;
  UPDATE public.profiles SET is_banned = true WHERE id = follower_id;
  PERFORM set_config('request.jwt.claim.sub', owner_id::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
  IF public.pet_followers(pet) @> jsonb_build_array(jsonb_build_object('follower_id', follower_id)) THEN
    RAISE EXCEPTION 'Banned follower must be excluded';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '{}', true);
  UPDATE public.profiles SET is_banned = false WHERE id = follower_id;
  INSERT INTO public.community_blocks (blocker_id, blocked_id) VALUES (owner_id, follower_id);
  PERFORM set_config('request.jwt.claim.sub', owner_id::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
  IF public.pet_followers(pet) @> jsonb_build_array(jsonb_build_object('follower_id', follower_id)) THEN
    RAISE EXCEPTION 'Owner-to-follower block must be respected';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '{}', true);
  DELETE FROM public.community_blocks WHERE blocker_id = owner_id AND blocked_id = follower_id;
  INSERT INTO public.community_blocks (blocker_id, blocked_id) VALUES (follower_id, owner_id);
  PERFORM set_config('request.jwt.claim.sub', owner_id::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
  IF public.pet_followers(pet) @> jsonb_build_array(jsonb_build_object('follower_id', follower_id)) THEN
    RAISE EXCEPTION 'Follower-to-owner block must be respected';
  END IF;
END;
$tests$;
ROLLBACK;