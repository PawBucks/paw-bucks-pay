-- Execute through the privileged data tool. Every fixture rolls back.
-- What a listing's website says must be searchable, private to read directly, and never shown for a hidden listing.
BEGIN;
DO $$
DECLARE a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); r jsonb; denied int:=0; t text; u text:='https://zyxquark.example/';
BEGIN
 INSERT INTO public_pet_pros(id,business_name,category,address,website_url,source_url,source_key,reuse_confirmed) VALUES
  (a,'Zed Shop','pet store','1 Main St, Santa Monica, CA 90401',u,u,a::text,true),(b,'Yed Shop','pet store',NULL,u,u,b::text,true);
 INSERT INTO pet_pro_sites(listing_id,next_check_at) VALUES(a,now()+interval '1 hour'),(b,now()+interval '1 hour');
 PERFORM save_pet_pro_site(a,u,'read',1,false,(SELECT jsonb_agg(jsonb_build_object('d',d,'o','00:00','c','23:59')) FROM generate_series(0,6) d),
  '[{"label":"Zyxquark trim","price":40,"page_url":"https://zyxquark.example/p"},{"label":"Additional zyxquark trim","price":5,"page_url":"https://zyxquark.example/p"},{"label":"Vornflax","price":null,"page_url":"https://zyxquark.example/p"},{"label":"Qwibble chow","price":null,"page_url":"https://zyxquark.example/p"}]',NULL);
 PERFORM save_pet_pro_site(b,u,'read',1,false,NULL,'[{"label":"Zyxquark trim","price":20,"page_url":"https://zyxquark.example/p"}]',NULL);
 EXECUTE 'SET LOCAL ROLE anon';
 r:=search_pet_care_network('zyxquark trim',NULL,NULL,5,'price');
 IF r#>>'{providers,0,id}'<>b::text OR (r#>>'{providers,1,price_from}')::numeric<>40 THEN RAISE EXCEPTION 'Price order, or an extra used as the price: %',r->'providers'; END IF;
 IF r#>>'{providers,1,open_now}'<>'true' OR r#>>'{providers,0,open_now}' IS NOT NULL THEN RAISE EXCEPTION 'Open now wrong'; END IF;
 -- A brand on one line and the food on another still find the shop, naming the brand.
 r:=search_pet_care_network('vornflax qwibble');
 IF r#>>'{providers,0,site_offer}'<>'Vornflax' THEN RAISE EXCEPTION 'Brand across lines: %',r->'providers'; END IF;
 IF jsonb_array_length(get_pet_pro_site_details(a)->'prices')<>2 THEN RAISE EXCEPTION 'Listing page prices'; END IF;
 FOREACH t IN ARRAY ARRAY['SELECT 1 FROM pet_pro_site_items','SELECT 1 FROM pet_pro_sites','SELECT claim_pet_pro_sites(1)','SELECT pet_pro_site_progress()'] LOOP
  BEGIN EXECUTE t; EXCEPTION WHEN insufficient_privilege THEN denied:=denied+1; END; END LOOP;
 IF denied<>4 THEN RAISE EXCEPTION 'Guest reached private data: %',denied; END IF;
 EXECUTE 'RESET ROLE';
 UPDATE public_pet_pros SET is_hidden=true WHERE id=b;
 r:=search_pet_care_network('zyxquark trim');
 IF r->'providers' @> jsonb_build_array(jsonb_build_object('id',b)) OR get_pet_pro_site_details(b) IS NOT NULL THEN RAISE EXCEPTION 'Hidden listing shown'; END IF;
 -- One failed re-read keeps the facts; a site that refuses readers loses them at once.
 PERFORM save_pet_pro_site(a,u,'failed',0,false,NULL,'[]',NULL);
 IF NOT EXISTS(SELECT 1 FROM pet_pro_site_items WHERE listing_id=a) THEN RAISE EXCEPTION 'One failure erased the facts'; END IF;
 PERFORM save_pet_pro_site(a,u,'blocked',0,false,NULL,'[]',NULL);
 IF EXISTS(SELECT 1 FROM pet_pro_site_items WHERE listing_id=a) OR get_pet_pro_site_details(a) IS NOT NULL THEN RAISE EXCEPTION 'Refused site kept'; END IF;
 UPDATE public_pet_pros SET website_url='https://new.example/' WHERE id=a;
 IF EXISTS(SELECT 1 FROM pet_pro_sites WHERE listing_id=a) THEN RAISE EXCEPTION 'New website not restarted'; END IF;
END $$;
ROLLBACK;
