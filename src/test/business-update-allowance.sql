-- Execute through the privileged data tool. Every fixture and post rolls back.
BEGIN;
DO $$
DECLARE biz uuid; owner_id uuid; credit uuid; plan uuid; u uuid; st jsonb; denied boolean; n integer; exp1 timestamptz; pi text:='pi_test_'||gen_random_uuid();
BEGIN
 SELECT id INTO credit FROM merchant_market_services WHERE entitlement_key='business_update_credit' AND price_usd=10 AND billing_type='one_time';
 SELECT id INTO plan FROM merchant_market_services WHERE entitlement_key='business_update_unlimited' AND price_usd=50 AND billing_type='monthly';
 SELECT m.id,m.user_id INTO biz,owner_id FROM merchants m JOIN profiles p ON p.id=m.user_id WHERE m.approval_status='approved' AND NOT coalesce(m.is_paused,false) AND NOT coalesce(p.is_banned,false) AND NOT EXISTS(SELECT 1 FROM merchant_service_purchases x WHERE x.merchant_id=m.id AND x.service_id IN(credit,plan)) AND NOT EXISTS(SELECT 1 FROM merchant_update_usage y WHERE y.merchant_id=m.id) ORDER BY m.id LIMIT 1;
 IF credit IS NULL OR plan IS NULL OR biz IS NULL THEN RAISE EXCEPTION 'Missing fixtures'; END IF;
 IF business_update_cycle_start('2026-01-01Z','2026-01-30 23:59Z')<>'2026-01-01Z' OR business_update_cycle_start('2026-01-01Z','2026-01-31Z')<>'2026-01-31Z' THEN RAISE EXCEPTION 'Cycle must reset every 30 days from approval'; END IF;
 IF has_function_privilege('authenticated','record_business_update_payment(uuid,uuid,numeric,text,text,text)','execute') OR has_function_privilege('anon','business_update_status()','execute') OR has_table_privilege('authenticated','merchant_update_usage','select') THEN RAISE EXCEPTION 'Protected access'; END IF;

 PERFORM set_config('request.jwt.claims',json_build_object('sub',owner_id,'role','authenticated')::text,true);
 PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 INSERT INTO merchant_updates(merchant_id,title,body) VALUES(biz,'Free regression','x') RETURNING id INTO u;
 IF (SELECT is_promoted FROM merchant_updates WHERE id=u) THEN RAISE EXCEPTION 'Free post promoted'; END IF;
 UPDATE merchant_updates SET is_promoted=true, created_at='2030-01-01' WHERE id=u;
 IF (SELECT is_promoted OR created_at>now() FROM merchant_updates WHERE id=u) THEN RAISE EXCEPTION 'Owner self-promoted'; END IF;
 UPDATE community_posts SET is_promoted=true WHERE merchant_update_id=u;
 IF (SELECT is_promoted FROM community_posts WHERE merchant_update_id=u) THEN RAISE EXCEPTION 'Owner promoted feed copy'; END IF;
 DELETE FROM merchant_updates WHERE id=u;
 IF (business_update_status()->>'free_available')::boolean THEN RAISE EXCEPTION 'Delete returned free post'; END IF;
 denied:=false; BEGIN INSERT INTO merchant_updates(merchant_id,title,body) VALUES(biz,'Second','x'); EXCEPTION WHEN OTHERS THEN denied:=SQLERRM='BUSINESS_UPDATE_PAYMENT_REQUIRED'; END; IF NOT denied THEN RAISE EXCEPTION 'Second free post allowed'; END IF;
 denied:=false; BEGIN INSERT INTO community_posts(author_id,author_name,text,post_kind,category,merchant_id) VALUES(owner_id,'x','bypass','update','general',biz); EXCEPTION WHEN OTHERS THEN denied:=true; END; IF NOT denied THEN RAISE EXCEPTION 'Feed bypass allowed'; END IF;
 EXECUTE 'RESET ROLE';

 PERFORM record_business_update_payment(biz,credit,10,pi);
 PERFORM record_business_update_payment(biz,credit,10,pi);
 IF (business_update_status()->>'credits')::int<>1 THEN RAISE EXCEPTION 'Repeated payment event duplicated credit'; END IF;
 EXECUTE 'SET LOCAL ROLE authenticated';
 INSERT INTO merchant_updates(merchant_id,title,body) VALUES(biz,'Paid regression','x') RETURNING id INTO u;
 IF NOT (SELECT is_promoted FROM merchant_updates WHERE id=u) OR NOT (SELECT is_promoted FROM community_posts WHERE merchant_update_id=u) THEN RAISE EXCEPTION 'Paid post not promoted in both places'; END IF;
 denied:=false; BEGIN INSERT INTO merchant_updates(merchant_id,title,body) VALUES(biz,'Third','x'); EXCEPTION WHEN OTHERS THEN denied:=true; END; IF NOT denied THEN RAISE EXCEPTION 'Credit used twice'; END IF;
 EXECUTE 'RESET ROLE';

 PERFORM record_business_update_payment(biz,plan,50,pi||'_plan','cus_test','pm_test');
 st:=business_update_status(); exp1:=(st#>>'{plan,expires_at}')::timestamptz;
 IF NOT (st#>>'{plan,auto_renew}')::boolean OR exp1<>now()+interval '30 days' THEN RAISE EXCEPTION 'Plan period wrong'; END IF;
 EXECUTE 'SET LOCAL ROLE authenticated';
 INSERT INTO merchant_updates(merchant_id,title,body) VALUES(biz,'Unlimited 1','x'),(biz,'Unlimited 2','x');
 PERFORM set_business_update_auto_renew(false);
 IF (business_update_status()#>>'{plan,auto_renew}')::boolean OR business_update_status()->'plan'='null'::jsonb THEN RAISE EXCEPTION 'Cancel must keep access without renewal'; END IF;
 PERFORM set_business_update_auto_renew(true);
 EXECUTE 'RESET ROLE';
 SELECT count(*) INTO n FROM merchant_updates WHERE merchant_id=biz AND title LIKE 'Unlimited %' AND is_promoted; IF n<>2 THEN RAISE EXCEPTION 'Unlimited posts not promoted'; END IF;
 PERFORM record_business_update_payment(biz,plan,50,pi||'_renew','cus_test','pm_test');
 IF (business_update_status()#>>'{plan,expires_at}')::timestamptz<>exp1+interval '30 days' THEN RAISE EXCEPTION 'Renewal lost paid days'; END IF;
 SELECT count(*) INTO n FROM merchant_service_purchases WHERE merchant_id=biz AND service_id=plan AND auto_renew; IF n<>1 THEN RAISE EXCEPTION 'Two renewing plans'; END IF;
 PERFORM reverse_business_update_payment(pi||'_renew');
 IF business_update_status()->'plan'<>'null'::jsonb THEN RAISE EXCEPTION 'Refunded plan still active'; END IF;
END $$;
ROLLBACK;
