-- Execute through the privileged data tool. Every fixture rolls back.
-- Explicit species wording changes ranking, not eligibility; sitter intent beats a training name.
BEGIN;
DO $$
DECLARE
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); e uuid := gen_random_uuid();
  c uuid := gen_random_uuid(); d uuid := gen_random_uuid();
  r jsonb; u text := 'https://zyxquark.example/';
BEGIN
  IF public.pet_search_species('cat grooming') <> 'cat' THEN RAISE EXCEPTION 'Cat intent not detected'; END IF;
  IF public.pet_search_species('puppy grooming') <> 'dog' THEN RAISE EXCEPTION 'Puppy intent not detected'; END IF;
  IF public.pet_search_species('cat and dog grooming') IS NOT NULL THEN RAISE EXCEPTION 'Mixed species should stay neutral'; END IF;
  IF public.pet_species_boost(NULL, 'dogs only') <> 0 THEN RAISE EXCEPTION 'Neutral search changed score'; END IF;

  INSERT INTO public_pet_pros(id,business_name,category,address,website_url,source_url,source_key,reuse_confirmed) VALUES
    (a,'Zyxquark Cat Groomer','grooming','1 Main St, Santa Monica, CA 90401',u,u,a::text,true),
    (b,'Zyxquark Dog Groomer','grooming','2 Main St, Santa Monica, CA 90401',u,u,b::text,true),
    (e,'Zyxquark Groomer','grooming','3 Main St, Santa Monica, CA 90401',u,u,e::text,true),
    (c,'Zyxquark Sit Means Sit','training','4 Main St, Santa Monica, CA 90401',u,u,c::text,true),
    (d,'Zyxquark Home Pet Care','pet sitting','5 Main St, Santa Monica, CA 90401',u,u,d::text,true);
  INSERT INTO pet_pro_sites(listing_id,next_check_at)
    SELECT id, now() + interval '1 hour' FROM unnest(ARRAY[a,b,e,c,d]) AS id;
  PERFORM save_pet_pro_site(a,u,'read',1,false,NULL,'[{"label":"Zyxquark Cat Grooming","price":80,"page_url":"https://zyxquark.example/cat"}]',NULL);
  PERFORM save_pet_pro_site(b,u,'read',1,false,NULL,'[{"label":"Zyxquark Dog Grooming","price":70,"page_url":"https://zyxquark.example/dog"}]',NULL);
  PERFORM save_pet_pro_site(e,u,'read',1,false,NULL,'[{"label":"Zyxquark Grooming","price":75,"page_url":"https://zyxquark.example/all"}]',NULL);
  PERFORM save_pet_pro_site(c,u,'read',1,false,NULL,'[{"label":"Zyxquark Sit Means Sit Training","price":100,"page_url":"https://zyxquark.example/training"}]',NULL);
  PERFORM save_pet_pro_site(d,u,'read',1,false,NULL,'[{"label":"Zyxquark Pet Sitting","price":60,"page_url":"https://zyxquark.example/sitting"}]',NULL);

  EXECUTE 'SET LOCAL ROLE anon';
  r := search_pet_care_network('Cat zyxquark',NULL,NULL,10,'best');
  IF r#>>'{providers,0,id}' <> a::text THEN RAISE EXCEPTION 'Cat evidence did not lead: %', r->'providers'; END IF;
  IF NOT (r->'providers' @> jsonb_build_array(jsonb_build_object('id',e))) THEN RAISE EXCEPTION 'Neutral groomer was hidden: %', r->'providers'; END IF;
  IF r#>>'{providers,0,site_offer}' <> 'Zyxquark Cat Grooming' THEN RAISE EXCEPTION 'Wrong cat evidence shown: %', r->'providers'; END IF;

  r := search_pet_care_network('Dog zyxquark',NULL,NULL,10,'best');
  IF r#>>'{providers,0,id}' <> b::text THEN RAISE EXCEPTION 'Dog evidence did not lead: %', r->'providers'; END IF;

  r := search_pet_care_network('Zyxquark pet sitter',NULL,NULL,10,'best');
  IF r#>>'{providers,0,id}' <> d::text THEN RAISE EXCEPTION 'Training outranked a real sitter: %', r->'providers'; END IF;
  IF r#>>'{providers,0,site_offer}' <> 'Zyxquark Pet Sitting' THEN RAISE EXCEPTION 'Wrong sitter evidence shown: %', r->'providers'; END IF;
END $$;
ROLLBACK;
