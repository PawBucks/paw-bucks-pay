CREATE TABLE public.pet_care_cards (pet_id uuid PRIMARY KEY REFERENCES public.pet_profiles(id) ON DELETE CASCADE, notes jsonb NOT NULL DEFAULT '{}'::jsonb, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.pet_care_card_shares (pet_id uuid NOT NULL REFERENCES public.pet_care_cards(pet_id) ON DELETE CASCADE, merchant_id uuid NOT NULL REFERENCES public.merchants(id) ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(pet_id,merchant_id));
CREATE INDEX pet_care_card_shares_merchant_idx ON public.pet_care_card_shares(merchant_id,pet_id);
REVOKE ALL ON public.pet_care_cards,public.pet_care_card_shares FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.pet_care_cards,public.pet_care_card_shares TO authenticated;
GRANT ALL ON public.pet_care_cards,public.pet_care_card_shares TO service_role;
ALTER TABLE public.pet_care_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pet_care_card_shares ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.care_pair_allowed(p_owner uuid,p_merchant uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT auth.uid() IS NOT NULL AND EXISTS(SELECT 1 FROM merchants m JOIN profiles o ON o.id=p_owner JOIN profiles b ON b.id=m.user_id WHERE m.id=p_merchant AND auth.uid() IN(p_owner,m.user_id) AND NOT coalesce(o.is_banned,false) AND NOT coalesce(b.is_banned,false) AND m.approval_status='approved' AND NOT coalesce(m.is_paused,false) AND NOT EXISTS(SELECT 1 FROM community_blocks c WHERE (c.blocker_id=p_owner AND c.blocked_id=m.user_id) OR (c.blocked_id=p_owner AND c.blocker_id=m.user_id)));
$$;
CREATE FUNCTION public.care_card_access(p_pet uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT auth.uid() IS NOT NULL AND NOT public.is_user_banned(auth.uid()) AND EXISTS(SELECT 1 FROM pet_profiles p WHERE p.id=p_pet AND (p.user_id=auth.uid() OR EXISTS(SELECT 1 FROM pet_care_card_shares s JOIN merchants m ON m.id=s.merchant_id WHERE s.pet_id=p.id AND m.user_id=auth.uid() AND public.care_pair_allowed(p.user_id,m.id))));
$$;
CREATE POLICY care_card_read ON public.pet_care_cards FOR SELECT TO authenticated USING(public.care_card_access(pet_id));
CREATE POLICY care_share_owner_read ON public.pet_care_card_shares FOR SELECT TO authenticated USING(EXISTS(SELECT 1 FROM pet_profiles p WHERE p.id=pet_id AND p.user_id=(select auth.uid())) AND NOT (select public.is_user_banned((select auth.uid()))));
CREATE FUNCTION public.save_pet_care_card(p_pet uuid,p_notes jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF auth.uid() IS NULL OR public.is_user_banned(auth.uid()) OR NOT EXISTS(SELECT 1 FROM pet_profiles WHERE id=p_pet AND user_id=auth.uid()) THEN RAISE EXCEPTION 'Only the pet owner can edit this Care Card' USING ERRCODE='42501'; END IF;
 IF p_notes IS NULL OR jsonb_typeof(p_notes)<>'object' THEN RAISE EXCEPTION 'Invalid care notes'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_each(p_notes) e WHERE e.key NOT IN('feeding','routine','alone_time','behavior','allergies','emergency') OR jsonb_typeof(e.value)<>'string' OR length(e.value#>>'{}')>1000) THEN RAISE EXCEPTION 'Invalid care notes'; END IF;
 INSERT INTO pet_care_cards(pet_id,notes) VALUES(p_pet,p_notes) ON CONFLICT(pet_id) DO UPDATE SET notes=excluded.notes,updated_at=now();
END; $$;
CREATE FUNCTION public.set_pet_care_card_share(p_pet uuid,p_merchant uuid,p_shared boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF auth.uid() IS NULL OR public.is_user_banned(auth.uid()) OR NOT EXISTS(SELECT 1 FROM pet_profiles WHERE id=p_pet AND user_id=auth.uid()) THEN RAISE EXCEPTION 'Only the pet owner can share this Care Card' USING ERRCODE='42501'; END IF;
 IF p_shared IS NULL THEN RAISE EXCEPTION 'Choose a sharing setting'; END IF;
 IF NOT p_shared THEN DELETE FROM pet_care_card_shares WHERE pet_id=p_pet AND merchant_id=p_merchant; RETURN; END IF;
 IF NOT public.care_pair_allowed(auth.uid(),p_merchant) OR NOT EXISTS(SELECT 1 FROM service_bookings WHERE user_id=auth.uid() AND merchant_id=p_merchant UNION ALL SELECT 1 FROM merchant_messages WHERE user_id=auth.uid() AND merchant_id=p_merchant) THEN RAISE EXCEPTION 'Choose a connected Pet Pro' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pet_care_cards WHERE pet_id=p_pet) THEN RAISE EXCEPTION 'Save your Care Card first'; END IF;
 INSERT INTO pet_care_card_shares(pet_id,merchant_id) VALUES(p_pet,p_merchant) ON CONFLICT DO NOTHING;
END; $$;
CREATE FUNCTION public.care_card_connections(p_pet uuid,p_offset integer DEFAULT 0) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF auth.uid() IS NULL OR public.is_user_banned(auth.uid()) OR NOT EXISTS(SELECT 1 FROM pet_profiles WHERE id=p_pet AND user_id=auth.uid()) THEN RETURN '[]'::jsonb; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) FROM (SELECT m.id,m.business_name,EXISTS(SELECT 1 FROM pet_care_card_shares s WHERE s.pet_id=p_pet AND s.merchant_id=m.id) AS shared,public.care_pair_allowed(auth.uid(),m.id) AS available FROM merchants m WHERE m.id IN(SELECT merchant_id FROM service_bookings WHERE user_id=auth.uid() UNION SELECT merchant_id FROM merchant_messages WHERE user_id=auth.uid() UNION SELECT merchant_id FROM pet_care_card_shares WHERE pet_id=p_pet) ORDER BY m.business_name,m.id LIMIT 20 OFFSET greatest(coalesce(p_offset,0),0)) t);
END; $$;
CREATE FUNCTION public.shared_pet_care_cards(p_merchant uuid,p_customer uuid,p_pet uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM merchants WHERE id=p_merchant AND user_id=auth.uid()) OR NOT public.care_pair_allowed(p_customer,p_merchant) THEN RETURN '[]'::jsonb; END IF;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('pet_id',p.id,'pet_name',p.name,'notes',c.notes,'updated_at',c.updated_at) ORDER BY p.name,p.id),'[]'::jsonb) FROM pet_care_card_shares s JOIN pet_care_cards c ON c.pet_id=s.pet_id JOIN pet_profiles p ON p.id=c.pet_id WHERE s.merchant_id=p_merchant AND p.user_id=p_customer AND (p_pet IS NULL OR p.id=p_pet));
END; $$;
REVOKE ALL ON FUNCTION public.care_pair_allowed(uuid,uuid),public.care_card_access(uuid),public.save_pet_care_card(uuid,jsonb),public.set_pet_care_card_share(uuid,uuid,boolean),public.care_card_connections(uuid,integer),public.shared_pet_care_cards(uuid,uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.care_pair_allowed(uuid,uuid),public.care_card_access(uuid),public.save_pet_care_card(uuid,jsonb),public.set_pet_care_card_share(uuid,uuid,boolean),public.care_card_connections(uuid,integer),public.shared_pet_care_cards(uuid,uuid,uuid) TO authenticated,service_role;
CREATE INDEX IF NOT EXISTS grooming_report_cards_booking_idx ON public.grooming_report_cards(booking_id);
CREATE INDEX IF NOT EXISTS grooming_report_cards_customer_idx ON public.grooming_report_cards(customer_user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS grooming_report_cards_merchant_idx ON public.grooming_report_cards(merchant_id);
CREATE INDEX IF NOT EXISTS grooming_report_cards_pet_idx ON public.grooming_report_cards(pet_id);
CREATE INDEX IF NOT EXISTS grooming_report_photos_report_idx ON public.grooming_report_photos(report_id);
CREATE FUNCTION public.visit_report_access(p_report uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT EXISTS(SELECT 1 FROM grooming_report_cards g JOIN merchants m ON m.id=g.merchant_id WHERE g.id=p_report AND public.care_pair_allowed(g.customer_user_id,m.id) AND (m.user_id=auth.uid() OR (g.customer_user_id=auth.uid() AND g.status='sent')));
$$;
DROP POLICY IF EXISTS "Merchants can manage their report cards" ON public.grooming_report_cards;
DROP POLICY IF EXISTS "Customers can view sent report cards" ON public.grooming_report_cards;
DROP POLICY IF EXISTS "Merchants can manage photos for their reports" ON public.grooming_report_photos;
DROP POLICY IF EXISTS "Customers can view photos for their sent reports" ON public.grooming_report_photos;
CREATE POLICY private_visit_report_read ON public.grooming_report_cards FOR SELECT TO authenticated USING(public.visit_report_access(id));
CREATE POLICY private_visit_photo_read ON public.grooming_report_photos FOR SELECT TO authenticated USING(public.visit_report_access(report_id));
REVOKE ALL ON public.grooming_report_cards,public.grooming_report_photos FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.grooming_report_cards,public.grooming_report_photos TO authenticated;
GRANT ALL ON public.grooming_report_cards,public.grooming_report_photos TO service_role;
CREATE FUNCTION public.save_visit_report(p_booking uuid,p_notes jsonb,p_photos jsonb,p_send boolean DEFAULT false) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE b service_bookings%rowtype; g grooming_report_cards%rowtype; photo jsonb; pname text;
BEGIN
 SELECT * INTO b FROM service_bookings WHERE id=p_booking FOR UPDATE;
 IF NOT FOUND OR auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM merchants WHERE id=b.merchant_id AND user_id=auth.uid()) OR NOT public.care_pair_allowed(b.user_id,b.merchant_id) THEN RAISE EXCEPTION 'Not allowed to write this report' USING ERRCODE='42501'; END IF;
 IF b.status<>'completed' THEN RAISE EXCEPTION 'Complete the visit before writing a report'; END IF;
 IF p_send IS NULL OR p_notes IS NULL OR jsonb_typeof(p_notes)<>'object' OR EXISTS(SELECT 1 FROM jsonb_each(p_notes) e WHERE e.key NOT IN('overall_notes','behavior_notes','skin_coat_notes','recommendations') OR jsonb_typeof(e.value)<>'string' OR length(e.value#>>'{}')>2000) THEN RAISE EXCEPTION 'Invalid report notes'; END IF;
 IF p_photos IS NULL OR jsonb_typeof(p_photos)<>'array' OR jsonb_array_length(p_photos)>8 THEN RAISE EXCEPTION 'Choose up to eight photos'; END IF;
 IF p_send AND length(trim(coalesce(p_notes->>'overall_notes','')))=0 THEN RAISE EXCEPTION 'Add a visit summary before sending'; END IF;
 SELECT * INTO g FROM grooming_report_cards WHERE booking_id=b.id ORDER BY created_at,id LIMIT 1 FOR UPDATE;
 IF g.status='sent' THEN RETURN g.id; END IF;
 SELECT name INTO pname FROM pet_profiles WHERE id=b.pet_id AND user_id=b.user_id;
 IF g.id IS NULL THEN INSERT INTO grooming_report_cards(booking_id,merchant_id,pet_id,customer_user_id,pet_name,status) VALUES(b.id,b.merchant_id,b.pet_id,b.user_id,pname,'draft') RETURNING * INTO g; END IF;
 FOR photo IN SELECT value FROM jsonb_array_elements(p_photos) LOOP
 IF jsonb_typeof(photo)<>'object' OR length(coalesce(photo->>'caption',''))>200 OR NOT EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='grooming-reports' AND o.name=photo->>'path' AND split_part(o.name,'/',1)=b.merchant_id::text AND split_part(o.name,'/',2)=g.id::text) THEN RAISE EXCEPTION 'Upload valid report photos first'; END IF;
 END LOOP;
 DELETE FROM grooming_report_photos WHERE report_id=g.id;
 INSERT INTO grooming_report_photos(report_id,photo_url,caption,display_order) SELECT g.id,value->>'path',value->>'caption',(ordinality-1)::integer FROM jsonb_array_elements(p_photos) WITH ORDINALITY;
 UPDATE grooming_report_cards SET overall_notes=p_notes->>'overall_notes',behavior_notes=p_notes->>'behavior_notes',skin_coat_notes=p_notes->>'skin_coat_notes',recommendations=p_notes->>'recommendations',status=CASE WHEN p_send THEN 'sent' ELSE 'draft' END,sent_at=CASE WHEN p_send THEN now() ELSE NULL END WHERE id=g.id;
 IF p_send THEN INSERT INTO notifications(user_id,title,message,category,link_url) VALUES(b.user_id,'Post-Visit Report ready','Your Pet Pro shared photos and notes from your completed visit.','transactional','/bookings/'||b.id::text); END IF;
 RETURN g.id;
END; $$;
CREATE FUNCTION public.visit_report_upload_allowed(p_name text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT EXISTS(SELECT 1 FROM grooming_report_cards g JOIN merchants m ON m.id=g.merchant_id WHERE m.user_id=auth.uid() AND split_part(p_name,'/',1)=m.id::text AND split_part(p_name,'/',2)=g.id::text AND g.status='draft' AND public.care_pair_allowed(g.customer_user_id,m.id));
$$;
DROP POLICY IF EXISTS "Merchants can upload grooming photos" ON storage.objects;
DROP POLICY IF EXISTS "Merchants can view their grooming photos" ON storage.objects;
DROP POLICY IF EXISTS "Customers can view grooming photos for their reports" ON storage.objects;
CREATE POLICY visit_report_photo_upload ON storage.objects FOR INSERT TO authenticated WITH CHECK(bucket_id='grooming-reports' AND public.visit_report_upload_allowed(name));
CREATE POLICY visit_report_photo_read ON storage.objects FOR SELECT TO authenticated USING(bucket_id='grooming-reports' AND EXISTS(SELECT 1 FROM public.grooming_report_photos p WHERE p.photo_url=name AND public.visit_report_access(p.report_id)));
CREATE POLICY visit_report_draft_photo_read ON storage.objects FOR SELECT TO authenticated USING(bucket_id='grooming-reports' AND public.visit_report_upload_allowed(name));
CREATE POLICY visit_report_draft_photo_delete ON storage.objects FOR DELETE TO authenticated USING(bucket_id='grooming-reports' AND public.visit_report_upload_allowed(name));
REVOKE ALL ON FUNCTION public.visit_report_access(uuid),public.save_visit_report(uuid,jsonb,jsonb,boolean),public.visit_report_upload_allowed(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.visit_report_access(uuid),public.save_visit_report(uuid,jsonb,jsonb,boolean),public.visit_report_upload_allowed(text) TO authenticated,service_role;