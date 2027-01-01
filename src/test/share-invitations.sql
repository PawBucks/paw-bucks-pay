-- Execute through the privileged data tool. Every fixture rolls back.
-- The joining accounts are existing ones whose email stands in for a later signup.
BEGIN;
DO $$
DECLARE ids uuid[]; o uuid; o2 uuid; m uuid; d uuid; me text; de text; inv uuid:=gen_random_uuid(); inv2 uuid:=gen_random_uuid(); dec uuid:=gen_random_uuid(); tok text:=repeat('a1',24); denied boolean; un uuid; ue text; uinv uuid:=gen_random_uuid();
BEGIN
 SELECT array_agg(id) INTO ids FROM (SELECT p.id FROM profiles p JOIN auth.users u ON u.id=p.id WHERE u.email_confirmed_at IS NOT NULL AND u.email IS NOT NULL AND NOT coalesce(p.is_banned,false) AND NOT EXISTS(SELECT 1 FROM shared_account_members s WHERE p.id IN(s.owner_id,s.member_id) OR lower(s.member_email)=lower(u.email)) ORDER BY p.id LIMIT 4) q;
 IF coalesce(array_length(ids,1),0)<4 THEN RAISE EXCEPTION 'Missing fixtures'; END IF;
 o:=ids[1]; o2:=ids[2]; m:=ids[3]; d:=ids[4];
 SELECT email INTO me FROM auth.users WHERE id=m; SELECT email INTO de FROM auth.users WHERE id=d;
 -- Saved with an email only, exactly as an invitation sent before signup.
 PERFORM set_config('request.jwt.claim.sub',o::text,true); EXECUTE 'SET LOCAL ROLE authenticated';
 INSERT INTO shared_account_members(id,owner_id,member_email) VALUES(inv,o,upper(me)),(dec,o,lower(de));
 PERFORM set_config('request.jwt.claim.sub',o2::text,true);
 INSERT INTO shared_account_members(id,owner_id,member_email) VALUES(inv2,o2,lower(me));
 EXECUTE 'RESET ROLE'; PERFORM set_config('request.jwt.claim.sub','',true);
 UPDATE shared_account_members SET invite_token=tok WHERE id=inv;
 -- A guest holding the link sees only a name; a wrong link shows nothing.
 EXECUTE 'SET LOCAL ROLE anon';
 IF get_share_invitation_owner(tok) IS NULL OR get_share_invitation_owner(repeat('b2',24)) IS NOT NULL THEN RAISE EXCEPTION 'Link lookup wrong'; END IF;
 denied:=false; BEGIN PERFORM respond_share_invitation(inv,true); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END; IF NOT denied THEN RAISE EXCEPTION 'Guest responded'; END IF;
 EXECUTE 'SET LOCAL ROLE authenticated';
 -- An account with an unconfirmed email cannot see or accept the invitation sent to it.
 EXECUTE 'RESET ROLE'; SELECT u.id,u.email INTO un,ue FROM auth.users u JOIN profiles p ON p.id=u.id WHERE u.email_confirmed_at IS NULL AND u.email IS NOT NULL LIMIT 1;
 IF un IS NOT NULL THEN -- runs only while such an account exists
 INSERT INTO shared_account_members(id,owner_id,member_email) VALUES(uinv,o,lower(ue)); EXECUTE 'SET LOCAL ROLE authenticated';
 PERFORM set_config('request.jwt.claim.sub',un::text,true);
 denied:=false; BEGIN PERFORM respond_share_invitation(uinv,true); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END; IF NOT denied THEN RAISE EXCEPTION 'Unconfirmed joined'; END IF;
 END IF;
 EXECUTE 'SET LOCAL ROLE authenticated';
 -- Another person is refused.
 PERFORM set_config('request.jwt.claim.sub',d::text,true);
 denied:=false; BEGIN PERFORM respond_share_invitation(inv,true); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END; IF NOT denied THEN RAISE EXCEPTION 'Stranger joined'; END IF;
 -- Decline works, gives no access and is final.
 PERFORM respond_share_invitation(dec,false);
 IF EXISTS(SELECT 1 FROM get_my_share_invitations()) OR is_shared_member_of(o) THEN RAISE EXCEPTION 'Decline failed'; END IF;
 denied:=false; BEGIN PERFORM respond_share_invitation(dec,true); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END; IF NOT denied THEN RAISE EXCEPTION 'Accepted after decline'; END IF;
 -- The invited person joins, and can belong to only one shared account.
 PERFORM set_config('request.jwt.claim.sub',m::text,true);
 IF (SELECT count(*) FROM get_my_share_invitations())<>2 OR is_shared_member_of(o) THEN RAISE EXCEPTION 'Invitations not matched'; END IF;
 PERFORM respond_share_invitation(inv,true);
 IF NOT is_shared_member_of(o) THEN RAISE EXCEPTION 'Join failed'; END IF;
 denied:=false; BEGIN PERFORM respond_share_invitation(inv2,true); EXCEPTION WHEN invalid_parameter_value THEN denied:=true; END; IF NOT denied THEN RAISE EXCEPTION 'Joined twice'; END IF;
 PERFORM respond_share_invitation(inv2,false);
 EXECUTE 'RESET ROLE';
 IF NOT EXISTS(SELECT 1 FROM shared_account_members WHERE id=inv AND member_id=m AND status='accepted' AND accepted_at IS NOT NULL AND invite_token IS NULL) OR (SELECT status FROM shared_account_members WHERE id=dec)<>'declined' THEN RAISE EXCEPTION 'Saved state wrong'; END IF;
END $$;
SELECT 'share invitation checks passed' AS result;
ROLLBACK;
