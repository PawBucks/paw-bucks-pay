-- Execute through the privileged data tool. Every fixture rolls back.
BEGIN;
DO $$
DECLARE o uuid; m uuid; x uuid; op uuid:=gen_random_uuid(); mp uuid:=gen_random_uuid(); xp uuid:=gen_random_uuid(); inv uuid:=gen_random_uuid(); post uuid:=gen_random_uuid(); denied boolean; n int; who text;
BEGIN
 SELECT p.id INTO o FROM profiles p JOIN auth.users u ON u.id=p.id WHERE NOT coalesce(is_banned,false) AND NOT EXISTS(SELECT 1 FROM shared_account_members s WHERE p.id IN(s.owner_id,s.member_id)) ORDER BY p.id LIMIT 1;
 SELECT p.id INTO m FROM profiles p JOIN auth.users u ON u.id=p.id WHERE NOT coalesce(is_banned,false) AND p.id<>o AND NOT EXISTS(SELECT 1 FROM shared_account_members s WHERE p.id IN(s.owner_id,s.member_id)) ORDER BY p.id LIMIT 1;
 SELECT p.id INTO x FROM profiles p JOIN auth.users u ON u.id=p.id WHERE NOT coalesce(is_banned,false) AND p.id NOT IN(o,m) AND NOT EXISTS(SELECT 1 FROM shared_account_members s WHERE p.id IN(s.owner_id,s.member_id)) ORDER BY p.id LIMIT 1;
 IF x IS NULL THEN RAISE EXCEPTION 'Missing fixtures'; END IF;
 INSERT INTO pet_profiles(id,user_id,name,type) VALUES(op,o,'Owner pet','dog'),(mp,m,'Member pet','cat'),(xp,x,'Stranger pet','dog');
 IF has_function_privilege('anon','public.get_taggable_pets()','execute') THEN RAISE EXCEPTION 'Guest access'; END IF;
 -- The owner cannot accept on someone's behalf.
 PERFORM set_config('request.jwt.claim.sub',o::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 denied:=false; BEGIN INSERT INTO shared_account_members(owner_id,member_id,member_email,status) VALUES(o,x,'forced@example.com','accepted'); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END; IF NOT denied THEN RAISE EXCEPTION 'Forced membership'; END IF;
 INSERT INTO shared_account_members(id,owner_id,member_id,member_email,status) VALUES(inv,o,m,'tagging@example.com','pending');
 denied:=false; BEGIN UPDATE shared_account_members SET status='accepted' WHERE id=inv; EXCEPTION WHEN insufficient_privilege THEN denied:=true; END; IF NOT denied THEN RAISE EXCEPTION 'Owner accepted for member'; END IF;
 -- A pending invitation opens nothing.
 PERFORM set_config('request.jwt.claim.sub',m::text,true);
 IF EXISTS(SELECT 1 FROM get_taggable_pets() t WHERE t.id=op) THEN RAISE EXCEPTION 'Pending member sees pets'; END IF;
 denied:=false; BEGIN INSERT INTO community_posts(author_id,author_name,text,pet_id) VALUES(m,'x','t',op); EXCEPTION WHEN raise_exception THEN denied:=true; END; IF NOT denied THEN RAISE EXCEPTION 'Pending member tagged'; END IF;
 -- The invited member accepts, then tags the owner's pet under their own name.
 UPDATE shared_account_members SET status='accepted',accepted_at=now() WHERE id=inv;
 IF NOT EXISTS(SELECT 1 FROM get_taggable_pets() t WHERE t.id=op AND t.owner_name IS NOT NULL) OR NOT EXISTS(SELECT 1 FROM get_taggable_pets() t WHERE t.id=mp AND t.owner_name IS NULL) THEN RAISE EXCEPTION 'Member pet list wrong'; END IF;
 INSERT INTO community_posts(id,author_id,author_name,text,pet_id) VALUES(post,m,'x','Shared moment',op);
 SELECT pet_name INTO who FROM community_posts WHERE id=post AND author_id=m; IF who IS DISTINCT FROM 'Owner pet' THEN RAISE EXCEPTION 'Shared tag not saved'; END IF;
 denied:=false; BEGIN INSERT INTO community_posts(author_id,author_name,text,pet_id) VALUES(m,'x','t',xp); EXCEPTION WHEN raise_exception THEN denied:=true; END; IF NOT denied THEN RAISE EXCEPTION 'Tagged a stranger pet'; END IF;
 -- The owner tags the member's pet but cannot edit or delete the member's post.
 PERFORM set_config('request.jwt.claim.sub',o::text,true);
 INSERT INTO community_posts(author_id,author_name,text,pet_id) VALUES(o,'x','t',mp);
 UPDATE community_posts SET text='changed' WHERE id=post; GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'Owner edited member post'; END IF;
 DELETE FROM community_posts WHERE id=post; GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'Owner deleted member post'; END IF;
 -- Suspending the owner stops sharing; lifting it restores it.
 EXECUTE 'RESET ROLE'; PERFORM set_config('request.jwt.claim.sub','',true); UPDATE profiles SET is_banned=true WHERE id=o;
 PERFORM set_config('request.jwt.claim.sub',m::text,true);
 IF EXISTS(SELECT 1 FROM get_taggable_pets() t WHERE t.id=op) THEN RAISE EXCEPTION 'Banned owner still shared'; END IF;
 PERFORM set_config('request.jwt.claim.sub','',true); UPDATE profiles SET is_banned=false WHERE id=o;
 -- Removal stops new tags; old posts stay editable.
 PERFORM set_config('request.jwt.claim.sub',o::text,true); EXECUTE 'SET LOCAL ROLE authenticated'; DELETE FROM shared_account_members WHERE id=inv;
 PERFORM set_config('request.jwt.claim.sub',m::text,true);
 denied:=false; BEGIN INSERT INTO community_posts(author_id,author_name,text,pet_id) VALUES(m,'x','t',op); EXCEPTION WHEN raise_exception THEN denied:=true; END; IF NOT denied THEN RAISE EXCEPTION 'Removed member tagged'; END IF;
 UPDATE community_posts SET text='Edited' WHERE id=post;
 -- The owner can still delete a pet that someone else tagged.
 PERFORM set_config('request.jwt.claim.sub',o::text,true); DELETE FROM pet_profiles WHERE id=op;
 EXECUTE 'RESET ROLE';
 IF NOT EXISTS(SELECT 1 FROM community_posts WHERE id=post AND pet_id IS NULL AND pet_name IS NULL AND text='Edited') THEN RAISE EXCEPTION 'Pet deletion broke post'; END IF;
END $$;
SELECT 'shared pet tagging checks passed' AS result;
ROLLBACK;
