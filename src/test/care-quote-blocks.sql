-- Rollback-only regression for symmetric Community blocks in quote inboxes.
BEGIN;
DO $$
DECLARE uid uuid; mid uuid; owner_id uuid; rid uuid; cid uuid; block_id uuid; denied boolean;
BEGIN
 SELECT p.id INTO uid FROM profiles p WHERE NOT coalesce(p.is_banned,false) AND NOT EXISTS(SELECT 1 FROM merchants WHERE user_id=p.id) LIMIT 1;
 SELECT m.id,m.user_id INTO mid,owner_id FROM merchants m JOIN profiles p ON p.id=m.user_id WHERE m.approval_status='approved' AND NOT m.is_paused AND NOT coalesce(p.is_banned,false) AND NOT EXISTS(SELECT 1 FROM community_blocks WHERE (blocker_id=uid AND blocked_id=m.user_id) OR (blocked_id=uid AND blocker_id=m.user_id)) ORDER BY m.id LIMIT 1;
 INSERT INTO care_quote_requests(user_id,client_token,search_query,details,pet_name,species) VALUES(uid,gen_random_uuid(),'Walker','Block regression request','Regression pet','dog') RETURNING id INTO rid;
 INSERT INTO care_quote_recipients(request_id,merchant_id) VALUES(rid,mid) RETURNING id INTO cid;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true); PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
 INSERT INTO community_blocks(blocker_id,blocked_id) VALUES(uid,owner_id);
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.list_care_quotes(mid,0)) x WHERE x->>'id'=rid::text) THEN RAISE EXCEPTION 'Blocked business can read request'; END IF;
 denied:=false; BEGIN PERFORM public.respond_care_quote(cid,false,30,'Available'); EXCEPTION WHEN SQLSTATE '42501' THEN denied:=true; END; IF NOT denied THEN RAISE EXCEPTION 'Blocked business can reply'; END IF;
 DELETE FROM community_blocks WHERE blocker_id=uid AND blocked_id=owner_id;
 INSERT INTO community_blocks(blocker_id,blocked_id) VALUES(owner_id,uid);
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.list_care_quotes(mid,0)) x WHERE x->>'id'=rid::text) THEN RAISE EXCEPTION 'Reverse block exposes request'; END IF;
 denied:=false; BEGIN PERFORM public.respond_care_quote(cid,false,30,'Available'); EXCEPTION WHEN SQLSTATE '42501' THEN denied:=true; END; IF NOT denied THEN RAISE EXCEPTION 'Reverse block allows reply'; END IF;
END $$;
ROLLBACK;
