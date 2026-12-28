-- Run against Lovable Cloud with the privileged SQL tool. All fixtures roll back.
-- Existing business/profile records are read only; no real lead or notification is committed.
BEGIN;
DO $$
DECLARE uid uuid; mid uuid; merchant_owner uuid; token uuid:=gen_random_uuid(); rid uuid; cid uuid; denied boolean; result jsonb;
BEGIN
 SELECT p.id INTO uid FROM profiles p WHERE NOT coalesce(p.is_banned,false) AND NOT EXISTS(SELECT 1 FROM merchants WHERE user_id=p.id) LIMIT 1;
 SELECT m.id,m.user_id INTO mid,merchant_owner FROM merchants m JOIN profiles p ON p.id=m.user_id WHERE m.approval_status='approved' AND NOT m.is_paused AND NOT coalesce(p.is_banned,false) AND NOT EXISTS(SELECT 1 FROM community_blocks WHERE (blocker_id=uid AND blocked_id=m.user_id) OR (blocked_id=uid AND blocker_id=m.user_id)) ORDER BY m.id LIMIT 1;
 IF uid IS NULL OR mid IS NULL THEN RAISE EXCEPTION 'Need an unbanned pet parent and approved business fixture'; END IF;
 IF has_function_privilege('anon','public.create_care_quote(uuid,text,text,text,text,date,uuid[],double precision,double precision)','execute') OR has_function_privilege('anon','public.list_care_quotes(uuid,integer)','execute') THEN RAISE EXCEPTION 'Anonymous function access'; END IF;
 IF has_table_privilege('authenticated','public.care_quote_requests','insert') OR has_table_privilege('authenticated','public.care_quote_recipients','update') THEN RAISE EXCEPTION 'Direct browser writes allowed'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',uid,'role','authenticated')::text,true); PERFORM set_config('request.jwt.claim.sub',uid::text,true);
 -- A direct temporary request permits deterministic lifecycle testing without depending on search inventory.
 INSERT INTO care_quote_requests(user_id,client_token,search_query,details,pet_name,species) VALUES(uid,token,'Walker','SQL regression test for walking','Regression pet','dog') RETURNING id INTO rid;
 INSERT INTO care_quote_recipients(request_id,merchant_id) VALUES(rid,mid) RETURNING id INTO cid;
 IF public.create_care_quote(token,'Walker','SQL regression test for walking','Regression pet','dog',NULL,ARRAY[mid],NULL,NULL)<>rid THEN RAISE EXCEPTION 'Idempotency failed'; END IF;
 denied:=false; BEGIN PERFORM public.create_care_quote(gen_random_uuid(),'Walker','SQL regression test for walking','Regression pet','dog',NULL,ARRAY[mid,mid],NULL,NULL); EXCEPTION WHEN SQLSTATE '22023' THEN denied:=true; END; IF NOT denied THEN RAISE EXCEPTION 'Duplicate businesses accepted'; END IF;
 denied:=false; BEGIN PERFORM public.create_care_quote(gen_random_uuid(),'Walker','SQL regression test for walking','Regression pet','dog',NULL,ARRAY[mid,mid,mid,mid],NULL,NULL); EXCEPTION WHEN SQLSTATE '22023' THEN denied:=true; END; IF NOT denied THEN RAISE EXCEPTION 'Four businesses accepted'; END IF;
 denied:=false; BEGIN PERFORM public.respond_care_quote(cid,false,30.5,'Available'); EXCEPTION WHEN SQLSTATE '42501' THEN denied:=true; END; IF NOT denied THEN RAISE EXCEPTION 'Non-business reply allowed'; END IF;
 denied:=false; BEGIN PERFORM public.create_care_quote(gen_random_uuid(),'Walker','SQL regression test for walking','Regression pet','dog',NULL,ARRAY[gen_random_uuid()],NULL,NULL); EXCEPTION WHEN SQLSTATE '22023' THEN denied:=true; END; IF NOT denied THEN RAISE EXCEPTION 'Unmatched business accepted'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',merchant_owner,'role','authenticated')::text,true); PERFORM set_config('request.jwt.claim.sub',merchant_owner::text,true);
 result:=public.list_care_quotes(mid,0);
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(result) x WHERE x->>'id'=rid::text AND jsonb_array_length(x->'recipients')=1 AND NOT(x ? 'user_id')) THEN RAISE EXCEPTION 'Business inbox isolation failed'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.list_care_quotes(NULL,0)) x WHERE x->>'id'=rid::text) THEN RAISE EXCEPTION 'Business became request owner'; END IF;
 denied:=false; BEGIN PERFORM public.respond_care_quote(cid,false,30.999,'Available'); EXCEPTION WHEN SQLSTATE '22023' THEN denied:=true; END; IF NOT denied THEN RAISE EXCEPTION 'Fractional cents accepted'; END IF;
 PERFORM public.respond_care_quote(cid,false,30.5,'Available weekdays');
 denied:=false; BEGIN PERFORM public.respond_care_quote(cid,false,40,'Changed price'); EXCEPTION WHEN SQLSTATE '22023' THEN denied:=true; END; IF NOT denied THEN RAISE EXCEPTION 'Duplicate reply overwrote estimate'; END IF;
 IF NOT EXISTS(SELECT 1 FROM care_quote_recipients WHERE id=cid AND amount_usd=30.5 AND status='quoted') THEN RAISE EXCEPTION 'Estimate persistence failed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM notifications WHERE user_id=uid AND title='Quote request update' AND link_url='/my-quotes') THEN RAISE EXCEPTION 'Missing owner notification'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',uid,'role','authenticated')::text,true); PERFORM set_config('request.jwt.claim.sub',uid::text,true);
 PERFORM public.close_care_quote(rid,cid);
 IF NOT EXISTS(SELECT 1 FROM care_quote_requests WHERE id=rid AND status='selected') THEN RAISE EXCEPTION 'Selection persistence failed'; END IF;
 denied:=false; BEGIN PERFORM public.close_care_quote(rid,NULL); EXCEPTION WHEN SQLSTATE '22023' THEN denied:=true; END; IF NOT denied THEN RAISE EXCEPTION 'Closed request changed'; END IF;
 PERFORM set_config('request.jwt.claims','{}',true); PERFORM set_config('request.jwt.claim.sub','',true);
 IF public.list_care_quotes(NULL,0)<>'[]'::jsonb THEN RAISE EXCEPTION 'Anonymous read'; END IF;
 RAISE NOTICE 'Quote regression rules passed';
END $$;
ROLLBACK;
