-- Execute through the privileged data tool. Every fixture rolls back.
-- Nobody can book or move into a taken time; screens see taken times but not who booked; zones follow the address.
BEGIN;
DO $$
DECLARE m uuid; s uuid:=gen_random_uuid(); g uuid:=gen_random_uuid(); u1 uuid; u2 uuid; t date:=current_date+5; b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); n int; denied boolean;
BEGIN
 SELECT mp.id INTO m FROM merchants_public mp JOIN merchants r ON r.id=mp.id WHERE mp.approval_status='approved' AND NOT coalesce(mp.is_paused,false)
  AND NOT EXISTS(SELECT 1 FROM business_special_hours h WHERE h.merchant_id=mp.id) AND NOT EXISTS(SELECT 1 FROM service_bookings k WHERE k.merchant_id=mp.id) LIMIT 1;
 SELECT id INTO u1 FROM profiles WHERE id NOT IN (SELECT user_id FROM merchants WHERE user_id IS NOT NULL) AND id NOT IN (SELECT user_id FROM user_roles WHERE role::text IN ('admin','superadmin')) ORDER BY id LIMIT 1;
 SELECT id INTO u2 FROM profiles WHERE id>u1 AND id NOT IN (SELECT user_id FROM merchants WHERE user_id IS NOT NULL) AND id NOT IN (SELECT user_id FROM user_roles WHERE role::text IN ('admin','superadmin')) ORDER BY id LIMIT 1;
 IF m IS NULL OR u2 IS NULL THEN RAISE EXCEPTION 'Missing fixtures'; END IF;
 INSERT INTO merchant_services(id,merchant_id,name,category,duration_minutes,price,buffer_minutes,max_capacity,is_active) VALUES(s,m,'Solo','grooming',60,40,30,1,true),(g,m,'Group','daycare',60,40,0,2,true);
 INSERT INTO service_bookings(id,service_id,merchant_id,user_id,booking_date,start_time,end_time,status,total_price) VALUES(b,s,m,u1,t,'09:00','10:00','confirmed',40);
 -- Another member sees the taken time, not the booking.
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u2,'role','authenticated')::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 SELECT count(*) INTO n FROM service_bookings WHERE id=b; IF n<>0 THEN RAISE EXCEPTION 'Booking leaked'; END IF;
 IF NOT EXISTS(SELECT 1 FROM get_service_busy_times(s,t,b) WHERE start_min=540 AND end_min=630) THEN RAISE EXCEPTION 'Taken time hidden from another member'; END IF;
 denied:=false; BEGIN INSERT INTO service_bookings(service_id,merchant_id,user_id,booking_date,start_time,end_time,total_price) VALUES(s,m,u2,t,'09:30','10:30',40); EXCEPTION WHEN exclusion_violation THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Double booking accepted'; END IF;
 denied:=false; BEGIN INSERT INTO service_bookings(service_id,merchant_id,user_id,booking_date,start_time,end_time,total_price) VALUES(s,m,u2,t,'10:00','11:00',40); EXCEPTION WHEN exclusion_violation THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Buffer ignored'; END IF;
 INSERT INTO service_bookings(id,service_id,merchant_id,user_id,booking_date,start_time,end_time,total_price) VALUES(c,s,m,u2,t,'10:30','11:30',40);
 denied:=false; BEGIN UPDATE service_bookings SET start_time='09:30',end_time='10:30' WHERE id=c; EXCEPTION WHEN exclusion_violation THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Reschedule onto a taken time accepted'; END IF;
 UPDATE service_bookings SET start_time='11:00',end_time='12:00' WHERE id=c;
 IF EXISTS(SELECT 1 FROM get_service_busy_times(s,t,c) WHERE start_min>=630) THEN RAISE EXCEPTION 'Own booking should not block its own move'; END IF;
 EXECUTE 'RESET ROLE';
 UPDATE service_bookings SET status='cancelled' WHERE id=b;
 IF booking_time_taken(s,t,540,600) THEN RAISE EXCEPTION 'Cancelled time should reopen'; END IF;
 -- A service for two stays open until full, but not across other services.
 INSERT INTO service_bookings(service_id,merchant_id,user_id,booking_date,start_time,end_time,total_price) VALUES(g,m,u1,t,'14:00','15:00',40),(g,m,u2,t,'14:00','15:00',40);
 IF NOT booking_time_taken(g,t,840,900) OR NOT booking_time_taken(s,t,840,900) OR NOT booking_time_taken(g,t,660,720) THEN RAISE EXCEPTION 'Group limit wrong'; END IF;
 EXECUTE 'SET LOCAL ROLE anon'; PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
 IF NOT EXISTS(SELECT 1 FROM get_service_busy_times(g,t)) THEN RAISE EXCEPTION 'Guests need taken times'; END IF;
 denied:=false; BEGIN PERFORM booking_time_taken(g,t,0,1); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Guest called internal check'; END IF;
 EXECUTE 'RESET ROLE';
 -- Time zones
 IF timezone_from_address('3013 Lincoln Blvd, Santa Monica, CALIFORNIA 90405')<>'America/Los_Angeles' OR timezone_from_address('1 Main St, Austin, TX 78701')<>'America/Chicago'
  OR timezone_from_address('1 Main St, Albany, New York 12207-1234')<>'America/New_York' OR timezone_from_address('1 Main St Denver CO 80202, USA')<>'America/Denver' OR timezone_from_address('no zip') IS NOT NULL THEN RAISE EXCEPTION 'Zone from address'; END IF;
 UPDATE merchants SET address='1 Main St, Austin, TX 78701' WHERE id=m;
 IF (SELECT timezone FROM merchants WHERE id=m)<>'America/Chicago' THEN RAISE EXCEPTION 'Move should update zone'; END IF;
 UPDATE merchants SET timezone='America/Denver' WHERE id=m; UPDATE merchants SET address='1 Main St, Miami, FL 33101' WHERE id=m;
 IF (SELECT timezone FROM merchants WHERE id=m)<>'America/Denver' THEN RAISE EXCEPTION 'Owner choice overwritten'; END IF;
END $$;
ROLLBACK;
