CREATE TABLE public.care_quote_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 client_token uuid NOT NULL, search_query text NOT NULL CHECK(length(search_query) BETWEEN 2 AND 100),
 details text NOT NULL CHECK(length(details) BETWEEN 10 AND 2000), pet_name text NOT NULL CHECK(length(pet_name) BETWEEN 1 AND 80),
 species text NOT NULL CHECK(species IN ('dog','cat','other')), preferred_date date,
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','selected','cancelled')), created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(user_id,client_token)
);
CREATE INDEX care_quote_requests_owner_idx ON public.care_quote_requests(user_id,created_at DESC,id);
GRANT SELECT ON public.care_quote_requests TO authenticated; GRANT ALL ON public.care_quote_requests TO service_role;
ALTER TABLE public.care_quote_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY quote_request_owner_read ON public.care_quote_requests FOR SELECT TO authenticated USING(user_id=(select auth.uid()));
CREATE TABLE public.care_quote_recipients (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_id uuid NOT NULL REFERENCES public.care_quote_requests(id) ON DELETE CASCADE,
 merchant_id uuid NOT NULL REFERENCES public.merchants(id), status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','quoted','declined','selected')),
 amount_usd numeric(10,2) CHECK(amount_usd>0 AND amount_usd<=100000), reply text CHECK(length(reply)<=2000), responded_at timestamptz,
 UNIQUE(request_id,merchant_id)
);
CREATE INDEX care_quote_recipients_merchant_idx ON public.care_quote_recipients(merchant_id,request_id); CREATE INDEX care_quote_recipients_request_idx ON public.care_quote_recipients(request_id);
GRANT SELECT ON public.care_quote_recipients TO authenticated; GRANT ALL ON public.care_quote_recipients TO service_role;
ALTER TABLE public.care_quote_recipients ENABLE ROW LEVEL SECURITY;
CREATE POLICY quote_recipient_read ON public.care_quote_recipients FOR SELECT TO authenticated USING(
 EXISTS(SELECT 1 FROM public.care_quote_requests q WHERE q.id=request_id AND q.user_id=(select auth.uid())) OR
 EXISTS(SELECT 1 FROM public.merchants m WHERE m.id=merchant_id AND m.user_id=(select auth.uid())));
CREATE FUNCTION public.create_care_quote(p_token uuid,p_query text,p_details text,p_pet_name text,p_species text,p_date date,p_merchants uuid[],p_lat double precision DEFAULT NULL,p_lng double precision DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE uid uuid:=auth.uid(); rid uuid; results jsonb; eligible uuid[]; mid uuid; target uuid;
BEGIN
 IF uid IS NULL OR NOT EXISTS(SELECT 1 FROM profiles WHERE id=uid AND NOT coalesce(is_banned,false)) THEN RAISE EXCEPTION 'Sign in to request quotes' USING ERRCODE='42501'; END IF;
 SELECT id INTO rid FROM care_quote_requests WHERE user_id=uid AND client_token=p_token;
 IF rid IS NOT NULL THEN RETURN rid; END IF;
 IF p_token IS NULL OR coalesce(length(trim(p_query)),0) NOT BETWEEN 2 AND 100 OR coalesce(length(trim(p_details)),0) NOT BETWEEN 10 AND 2000 OR coalesce(length(trim(p_pet_name)),0) NOT BETWEEN 1 AND 80 OR p_species IS NULL OR p_species NOT IN ('dog','cat','other') OR (p_date IS NOT NULL AND p_date<(now() AT TIME ZONE 'America/New_York')::date) THEN RAISE EXCEPTION 'Check the request details and preferred date' USING ERRCODE='22023'; END IF;
 IF coalesce(cardinality(p_merchants),0) NOT BETWEEN 1 AND 3 OR (SELECT count(DISTINCT x) FROM unnest(p_merchants) x)<>cardinality(p_merchants) THEN RAISE EXCEPTION 'Choose one to three different businesses' USING ERRCODE='22023'; END IF;
 IF (p_lat IS NULL)<>(p_lng IS NULL) OR p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180 THEN RAISE EXCEPTION 'Invalid location' USING ERRCODE='22023'; END IF;
 results:=public.search_pet_care_network(trim(p_query),p_lat,p_lng,25);
 SELECT array_agg(DISTINCT x.id) INTO eligible FROM (
 SELECT (s->>'merchant_id')::uuid id FROM jsonb_array_elements(results->'services') s
 UNION SELECT (p->>'id')::uuid FROM jsonb_array_elements(results->'providers') p WHERE p->>'source'='network') x;
 FOREACH mid IN ARRAY p_merchants LOOP
  IF mid IS NULL OR NOT coalesce(mid=ANY(eligible),false) OR NOT EXISTS(SELECT 1 FROM merchants m JOIN profiles p ON p.id=m.user_id WHERE m.id=mid AND m.approval_status='approved' AND NOT coalesce(m.is_paused,false) AND m.user_id<>uid AND NOT coalesce(p.is_banned,false) AND NOT EXISTS(SELECT 1 FROM community_blocks b WHERE (b.blocker_id=uid AND b.blocked_id=m.user_id) OR (b.blocked_id=uid AND b.blocker_id=m.user_id))) THEN RAISE EXCEPTION 'A selected business is no longer eligible. Refresh your search.' USING ERRCODE='22023'; END IF;
 END LOOP;
 INSERT INTO care_quote_requests(user_id,client_token,search_query,details,pet_name,species,preferred_date) VALUES(uid,p_token,trim(p_query),trim(p_details),trim(p_pet_name),p_species,p_date) RETURNING id INTO rid;
 FOREACH mid IN ARRAY p_merchants LOOP
  INSERT INTO care_quote_recipients(request_id,merchant_id) VALUES(rid,mid);
  SELECT user_id INTO target FROM merchants WHERE id=mid;
  INSERT INTO notifications(user_id,title,message,category,link_url,is_read) VALUES(target,'New pet-care quote request','A pet parent requested a quote. Review the details in Customer Messages.','transactional','/merchant-messages',false);
 END LOOP;
 RETURN rid;
END $$;
CREATE FUNCTION public.respond_care_quote(p_recipient uuid,p_decline boolean,p_amount numeric,p_reply text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r care_quote_recipients; q care_quote_requests; uid uuid:=auth.uid(); business text;
BEGIN
 SELECT * INTO r FROM care_quote_recipients WHERE id=p_recipient;
 SELECT * INTO q FROM care_quote_requests WHERE id=r.request_id FOR UPDATE;
 IF uid IS NULL OR q.id IS NULL OR NOT EXISTS(SELECT 1 FROM merchants m JOIN profiles p ON p.id=m.user_id WHERE m.id=r.merchant_id AND m.user_id=uid AND m.approval_status='approved' AND NOT coalesce(m.is_paused,false) AND NOT coalesce(p.is_banned,false)) OR EXISTS(SELECT 1 FROM profiles WHERE id=q.user_id AND coalesce(is_banned,false)) OR EXISTS(SELECT 1 FROM community_blocks WHERE (blocker_id=uid AND blocked_id=q.user_id) OR (blocked_id=uid AND blocker_id=q.user_id)) THEN RAISE EXCEPTION 'Not allowed to reply' USING ERRCODE='42501'; END IF;
 IF q.status<>'open' THEN RAISE EXCEPTION 'This request is closed' USING ERRCODE='22023'; END IF;
 IF p_decline IS NULL OR coalesce(length(trim(p_reply)),0) NOT BETWEEN 1 AND 2000 OR (NOT p_decline AND (p_amount IS NULL OR p_amount<=0 OR p_amount>100000 OR p_amount<>round(p_amount,2))) THEN RAISE EXCEPTION 'Add a valid estimate and reply' USING ERRCODE='22023'; END IF;
 IF r.status<>'pending' THEN RAISE EXCEPTION 'You have already replied' USING ERRCODE='22023'; END IF;
 UPDATE care_quote_recipients SET status=CASE WHEN p_decline THEN 'declined' ELSE 'quoted' END,amount_usd=CASE WHEN p_decline THEN NULL ELSE p_amount END,reply=trim(p_reply),responded_at=now() WHERE id=r.id;
 SELECT business_name INTO business FROM merchants WHERE id=r.merchant_id;
 INSERT INTO notifications(user_id,title,message,category,link_url,is_read) VALUES(q.user_id,'Quote request update',business||' replied to your quote request.','transactional','/my-quotes',false);
END $$;
CREATE FUNCTION public.close_care_quote(p_request uuid,p_recipient uuid DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE q care_quote_requests; r care_quote_recipients; uid uuid:=auth.uid(); target uuid;
BEGIN
 SELECT * INTO q FROM care_quote_requests WHERE id=p_request FOR UPDATE;
 IF uid IS NULL OR q.user_id IS DISTINCT FROM uid OR NOT EXISTS(SELECT 1 FROM profiles WHERE id=uid AND NOT coalesce(is_banned,false)) THEN RAISE EXCEPTION 'Not your request' USING ERRCODE='42501'; END IF;
 IF q.status<>'open' THEN RAISE EXCEPTION 'This request is closed' USING ERRCODE='22023'; END IF;
 IF p_recipient IS NOT NULL THEN
  SELECT * INTO r FROM care_quote_recipients WHERE id=p_recipient AND request_id=q.id AND status='quoted';
  IF r.id IS NULL OR NOT EXISTS(SELECT 1 FROM merchants m JOIN profiles p ON p.id=m.user_id WHERE m.id=r.merchant_id AND m.approval_status='approved' AND NOT coalesce(m.is_paused,false) AND NOT coalesce(p.is_banned,false) AND NOT EXISTS(SELECT 1 FROM community_blocks WHERE (blocker_id=uid AND blocked_id=m.user_id) OR (blocked_id=uid AND blocker_id=m.user_id))) THEN RAISE EXCEPTION 'This quote is not available' USING ERRCODE='22023'; END IF;
  UPDATE care_quote_recipients SET status='selected' WHERE id=r.id;
 END IF;
 UPDATE care_quote_requests SET status=CASE WHEN p_recipient IS NULL THEN 'cancelled' ELSE 'selected' END WHERE id=q.id;
 FOR target IN SELECT m.user_id FROM care_quote_recipients c JOIN merchants m ON m.id=c.merchant_id WHERE c.request_id=q.id LOOP
 INSERT INTO notifications(user_id,title,message,category,link_url,is_read) VALUES(target,'Quote request closed','The pet parent closed a quote request. Check Customer Messages for its status.','transactional','/merchant-messages',false);
 END LOOP;
END $$;
CREATE FUNCTION public.list_care_quotes(p_merchant uuid DEFAULT NULL,p_offset integer DEFAULT 0) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE uid uuid:=auth.uid(); result jsonb;
BEGIN
 IF uid IS NULL OR NOT EXISTS(SELECT 1 FROM profiles WHERE id=uid AND NOT coalesce(is_banned,false)) THEN RETURN '[]'::jsonb; END IF;
 IF p_merchant IS NOT NULL AND NOT EXISTS(SELECT 1 FROM merchants WHERE id=p_merchant AND user_id=uid) THEN RETURN '[]'::jsonb; END IF;
 SELECT coalesce(jsonb_agg(t.obj ORDER BY t.created_at DESC,t.id DESC),'[]'::jsonb) INTO result FROM (
 SELECT q.id,q.created_at,jsonb_build_object('id',q.id,'search_query',q.search_query,'details',q.details,'pet_name',q.pet_name,'species',q.species,'preferred_date',q.preferred_date,'status',q.status,'created_at',q.created_at,'recipients',(
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.id,'merchant_id',r.merchant_id,'business_name',m.business_name,'status',r.status,'amount_usd',r.amount_usd,'reply',r.reply,'responded_at',r.responded_at) ORDER BY m.business_name,r.id),'[]'::jsonb) FROM care_quote_recipients r JOIN merchants m ON m.id=r.merchant_id JOIN profiles mp ON mp.id=m.user_id WHERE r.request_id=q.id AND (p_merchant IS NULL OR r.merchant_id=p_merchant) AND NOT coalesce(mp.is_banned,false) AND NOT EXISTS(SELECT 1 FROM community_blocks b WHERE (b.blocker_id=q.user_id AND b.blocked_id=m.user_id) OR (b.blocked_id=q.user_id AND b.blocker_id=m.user_id))
 )) obj FROM care_quote_requests q JOIN profiles qp ON qp.id=q.user_id WHERE NOT coalesce(qp.is_banned,false) AND ((p_merchant IS NULL AND q.user_id=uid) OR (p_merchant IS NOT NULL AND EXISTS(SELECT 1 FROM care_quote_recipients r WHERE r.request_id=q.id AND r.merchant_id=p_merchant) AND NOT EXISTS(SELECT 1 FROM community_blocks b WHERE (b.blocker_id=uid AND b.blocked_id=q.user_id) OR (b.blocked_id=uid AND b.blocker_id=q.user_id)))) ORDER BY q.created_at DESC,q.id DESC LIMIT 10 OFFSET greatest(coalesce(p_offset,0),0)
 ) t; RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.create_care_quote(uuid,text,text,text,text,date,uuid[],double precision,double precision), public.respond_care_quote(uuid,boolean,numeric,text), public.close_care_quote(uuid,uuid), public.list_care_quotes(uuid,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_care_quote(uuid,text,text,text,text,date,uuid[],double precision,double precision), public.respond_care_quote(uuid,boolean,numeric,text), public.close_care_quote(uuid,uuid), public.list_care_quotes(uuid,integer) TO authenticated,service_role;