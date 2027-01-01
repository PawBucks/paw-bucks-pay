CREATE FUNCTION public.get_my_share_invitations() RETURNS TABLE(id uuid, owner_name text, invited_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT s.id, COALESCE(NULLIF(trim(o.full_name), ''), 'A PawBucks member'), s.invited_at
  FROM public.shared_account_members s
  JOIN auth.users u ON u.id = auth.uid() AND u.email_confirmed_at IS NOT NULL
  LEFT JOIN public.profiles o ON o.id = s.owner_id
  WHERE s.status = 'pending' AND s.owner_id <> u.id
    AND (s.member_id = u.id OR (s.member_id IS NULL AND lower(trim(s.member_email)) = lower(u.email)))
    AND NOT COALESCE(o.is_banned, false) AND NOT public.is_user_banned(u.id)
  ORDER BY s.invited_at, s.id;
$$;
REVOKE ALL ON FUNCTION public.get_my_share_invitations() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_share_invitations() TO authenticated, service_role;

CREATE FUNCTION public.respond_share_invitation(p_invitation uuid, p_accept boolean) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL OR p_accept IS NULL THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('share_invitation:' || uid::text, 0));
  PERFORM 1 FROM public.shared_account_members WHERE id = p_invitation FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM public.get_my_share_invitations() i WHERE i.id = p_invitation) THEN
    RAISE EXCEPTION 'This invitation is no longer available' USING ERRCODE = '42501';
  END IF;
  IF NOT p_accept THEN
    UPDATE public.shared_account_members SET status = 'declined', invite_token = NULL WHERE id = p_invitation;
    RETURN 'declined';
  END IF;
  IF EXISTS (SELECT 1 FROM public.shared_account_members WHERE member_id = uid AND status = 'accepted') THEN
    RAISE EXCEPTION 'You already belong to a shared account' USING ERRCODE = '22023';
  END IF;
  UPDATE public.shared_account_members
    SET member_id = uid, status = 'accepted', accepted_at = now(), invite_token = NULL WHERE id = p_invitation;
  RETURN 'accepted';
END $$;
REVOKE ALL ON FUNCTION public.respond_share_invitation(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_share_invitation(uuid, boolean) TO authenticated, service_role;

-- The link only shows who sent the invitation; joining needs the invited, confirmed email address.
CREATE FUNCTION public.get_share_invitation_owner(p_token text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE(NULLIF(trim(o.full_name), ''), 'A PawBucks member')
  FROM public.shared_account_members s JOIN public.profiles o ON o.id = s.owner_id
  WHERE length(p_token) >= 32 AND s.invite_token = p_token AND s.status = 'pending' AND NOT COALESCE(o.is_banned, false);
$$;
REVOKE ALL ON FUNCTION public.get_share_invitation_owner(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_share_invitation_owner(text) TO anon, authenticated, service_role;

CREATE FUNCTION public.get_shared_account_owner_name() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT NULLIF(trim(o.full_name), '')
  FROM public.shared_account_members s JOIN public.profiles o ON o.id = s.owner_id
  WHERE s.member_id = auth.uid() AND s.status = 'accepted' ORDER BY s.accepted_at LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.get_shared_account_owner_name() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_shared_account_owner_name() TO authenticated, service_role;