CREATE OR REPLACE FUNCTION public.respond_care_quote(p_recipient uuid,p_decline boolean,p_amount numeric,p_reply text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r care_quote_recipients; q care_quote_requests; uid uuid:=auth.uid(); business text;
BEGIN
 SELECT * INTO r FROM care_quote_recipients WHERE id=p_recipient;
 SELECT * INTO q FROM care_quote_requests WHERE id=r.request_id FOR UPDATE;
 SELECT * INTO r FROM care_quote_recipients WHERE id=p_recipient;
 IF uid IS NULL OR q.id IS NULL OR NOT EXISTS(SELECT 1 FROM merchants m JOIN profiles p ON p.id=m.user_id WHERE m.id=r.merchant_id AND m.user_id=uid AND m.approval_status='approved' AND NOT coalesce(m.is_paused,false) AND NOT coalesce(p.is_banned,false)) OR EXISTS(SELECT 1 FROM profiles WHERE id=q.user_id AND coalesce(is_banned,false)) OR EXISTS(SELECT 1 FROM community_blocks WHERE (blocker_id=uid AND blocked_id=q.user_id) OR (blocked_id=uid AND blocker_id=q.user_id)) THEN RAISE EXCEPTION 'Not allowed to reply' USING ERRCODE='42501'; END IF;
 IF q.status<>'open' THEN RAISE EXCEPTION 'This request is closed' USING ERRCODE='22023'; END IF;
 IF p_decline IS NULL OR coalesce(length(trim(p_reply)),0) NOT BETWEEN 1 AND 2000 OR (NOT p_decline AND (p_amount IS NULL OR p_amount<=0 OR p_amount>100000 OR p_amount<>round(p_amount,2))) THEN RAISE EXCEPTION 'Add a valid estimate and reply' USING ERRCODE='22023'; END IF;
 IF r.status<>'pending' THEN RAISE EXCEPTION 'You have already replied' USING ERRCODE='22023'; END IF;
 UPDATE care_quote_recipients SET status=CASE WHEN p_decline THEN 'declined' ELSE 'quoted' END,amount_usd=CASE WHEN p_decline THEN NULL ELSE p_amount END,reply=trim(p_reply),responded_at=now() WHERE id=r.id;
 SELECT business_name INTO business FROM merchants WHERE id=r.merchant_id;
 INSERT INTO notifications(user_id,title,message,category,link_url,is_read) VALUES(q.user_id,'Quote request update',business||' replied to your quote request.','transactional','/my-quotes',false);
END $$;
REVOKE ALL ON FUNCTION public.respond_care_quote(uuid,boolean,numeric,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.respond_care_quote(uuid,boolean,numeric,text) TO authenticated,service_role;