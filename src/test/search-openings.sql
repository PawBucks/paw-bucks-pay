-- Execute through the privileged data tool. Every fixture rolls back.
-- Next opening must follow the booking screen's rules; sorting and distance must hold on live results.
BEGIN;
DO $$
DECLARE m uuid; s uuid:=gen_random_uuid(); u uuid; tz text; t date; b uuid:=gen_random_uuid(); r jsonb; denied boolean:=false;
BEGIN
 SELECT mp.id,coalesce(mp.timezone,'America/New_York') INTO m,tz FROM merchants_public mp WHERE mp.approval_status='approved' AND NOT coalesce(mp.is_paused,false)
  AND NOT EXISTS(SELECT 1 FROM merchant_availability a WHERE a.merchant_id=mp.id) AND NOT EXISTS(SELECT 1 FROM business_special_hours h WHERE h.merchant_id=mp.id)
  AND NOT EXISTS(SELECT 1 FROM merchant_booking_integrations i WHERE i.merchant_id=mp.id) AND NOT EXISTS(SELECT 1 FROM service_bookings k WHERE k.merchant_id=mp.id) LIMIT 1;
 SELECT id INTO u FROM profiles LIMIT 1;
 IF m IS NULL OR u IS NULL THEN RAISE EXCEPTION 'Missing fixtures'; END IF;
 t:=(now() AT TIME ZONE tz)::date;
 INSERT INTO merchant_services(id,merchant_id,name,category,duration_minutes,price,buffer_minutes,is_active) VALUES(s,m,'Zyxquark wash','grooming',60,40,30,true);
 IF service_next_opening(s) IS NOT NULL THEN RAISE EXCEPTION 'No hours should mean no opening'; END IF;
 INSERT INTO merchant_availability(merchant_id,day_of_week,start_time,end_time,slot_duration_minutes,is_active) SELECT m,n,'09:00','12:00',60,true FROM generate_series(0,6) n;
 INSERT INTO business_special_hours(merchant_id,special_date,label,is_closed,repeat_annually,windows) VALUES(m,t,'x',true,false,'[]');
 IF service_next_opening(s)<>jsonb_build_object('date',(t+1)::text,'time','09:00') THEN RAISE EXCEPTION 'Closed today: %',service_next_opening(s); END IF;
 INSERT INTO service_bookings(id,service_id,merchant_id,user_id,booking_date,start_time,end_time,status,total_price) VALUES(b,s,m,u,t+1,'09:00','10:00','confirmed',40);
 IF service_next_opening(s)->>'time'<>'11:00' THEN RAISE EXCEPTION 'Booking and buffer: %',service_next_opening(s); END IF;
 UPDATE service_bookings SET status='cancelled' WHERE id=b;
 IF service_next_opening(s)->>'time'<>'09:00' THEN RAISE EXCEPTION 'Cancelled time should reopen'; END IF;
 INSERT INTO merchant_availability_overrides(merchant_id,override_date,is_available) VALUES(m,t+1,false);
 IF service_next_opening(s)->>'date'<>(t+2)::text THEN RAISE EXCEPTION 'Blocked date offered'; END IF;
 INSERT INTO business_special_hours(merchant_id,special_date,label,is_closed,repeat_annually,windows) VALUES(m,t+1,'x',false,false,'[{"start_time":"14:00","end_time":"16:00"}]');
 IF service_next_opening(s)<>jsonb_build_object('date',(t+1)::text,'time','14:00') THEN RAISE EXCEPTION 'Special hours should win'; END IF;
 -- The search shows the service with that opening and its price.
 EXECUTE 'SET LOCAL ROLE anon';
 r:=search_pet_care_network('zyxquark');
 IF r#>>'{services,0,next_opening,time}'<>'14:00' OR (r#>>'{providers,0,price_from}')::numeric<>40 THEN RAISE EXCEPTION 'Search result: %',r; END IF;
 BEGIN PERFORM service_next_opening(s); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Guest called the calendar directly'; END IF;
 EXECUTE 'RESET ROLE';
 INSERT INTO business_special_hours(merchant_id,special_date,label,is_closed,repeat_annually,windows) VALUES(m,(t+1-interval '4 years')::date,'x',true,true,'[]');
 IF service_next_opening(s)->>'date'<>(t+2)::text THEN RAISE EXCEPTION 'Annual closure ignored'; END IF;
 UPDATE merchants SET is_paused=true WHERE id=m;
 IF service_next_opening(s) IS NOT NULL THEN RAISE EXCEPTION 'Disabled business offered'; END IF;
 -- Closest is in distance order, inside the chosen distance; price is in price order.
 r:=search_pet_care_network('groomer',34.0195,-118.4912,25,'closest',5);
 IF jsonb_array_length(r->'providers')<3 OR EXISTS(SELECT 1 FROM (SELECT (v->>'dist')::float8 d,lag((v->>'dist')::float8) OVER(ORDER BY n) p FROM jsonb_array_elements(r->'providers') WITH ORDINALITY x(v,n)) q WHERE d IS NULL OR d>5 OR d<p) THEN RAISE EXCEPTION 'Closest order wrong'; END IF;
 r:=search_pet_care_network('walk',NULL,NULL,25,'price');
 IF EXISTS(SELECT 1 FROM (SELECT (v->>'price')::numeric d,lag((v->>'price')::numeric) OVER(ORDER BY n) p FROM jsonb_array_elements(r->'services') WITH ORDINALITY x(v,n)) q WHERE d<p) THEN RAISE EXCEPTION 'Price order wrong'; END IF;
END $$;
ROLLBACK;
