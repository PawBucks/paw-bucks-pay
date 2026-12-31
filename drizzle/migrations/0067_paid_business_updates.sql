ALTER TABLE public.merchant_market_services
  ADD COLUMN IF NOT EXISTS entitlement_key text UNIQUE,
  ADD COLUMN IF NOT EXISTS stripe_product_id text,
  ADD COLUMN IF NOT EXISTS stripe_price_id text;
UPDATE public.merchant_market_services SET entitlement_key='business_update_credit', stripe_product_id='prod_VuamRTnY6mQPwe', stripe_price_id='price_1UslasHn6eXqpJI77pUMq4WN', display_order=25, icon='Megaphone' WHERE id='859e854e-48b9-41be-8814-affdda7d3acd';
UPDATE public.merchant_market_services SET entitlement_key='business_update_unlimited', stripe_product_id='prod_VualivHaE3QK0e', stripe_price_id='price_1UslZWHn6eXqpJI76JIyFcUP', display_order=26, icon='Megaphone' WHERE id='10353ceb-42d2-4336-86fe-b627c05eb429';

ALTER TABLE public.merchant_service_purchases
  ADD COLUMN IF NOT EXISTS auto_renew boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS stripe_customer_id text,
  ADD COLUMN IF NOT EXISTS stripe_payment_method_id text,
  ADD COLUMN IF NOT EXISTS renewal_attempts integer NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS merchant_service_purchases_pi_key ON public.merchant_service_purchases(stripe_payment_intent_id);
CREATE INDEX IF NOT EXISTS merchant_service_purchases_merchant_service_idx ON public.merchant_service_purchases(merchant_id, service_id, status);
CREATE INDEX IF NOT EXISTS merchant_service_purchases_renewal_idx ON public.merchant_service_purchases(expires_at) WHERE auto_renew;

ALTER TABLE public.merchant_updates ADD COLUMN IF NOT EXISTS is_promoted boolean NOT NULL DEFAULT false;
ALTER TABLE public.community_posts ADD COLUMN IF NOT EXISTS is_promoted boolean NOT NULL DEFAULT false;

-- Survives deletion of the update itself, so the free post cannot be reclaimed.
CREATE TABLE public.merchant_update_usage (
  update_id uuid PRIMARY KEY,
  merchant_id uuid NOT NULL REFERENCES public.merchants(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('free','credit','unlimited')),
  purchase_id uuid REFERENCES public.merchant_service_purchases(id) ON DELETE SET NULL,
  used_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.merchant_update_usage TO service_role;
ALTER TABLE public.merchant_update_usage ENABLE ROW LEVEL SECURITY;
CREATE INDEX merchant_update_usage_merchant_idx ON public.merchant_update_usage(merchant_id, source, used_at DESC);
CREATE INDEX merchant_update_usage_purchase_idx ON public.merchant_update_usage(purchase_id);

CREATE OR REPLACE FUNCTION public.business_update_cycle_start(p_anchor timestamptz, p_at timestamptz)
RETURNS timestamptz LANGUAGE sql IMMUTABLE SET search_path=public AS $$
  SELECT p_anchor + make_interval(secs => GREATEST(0, floor(extract(epoch FROM (p_at - p_anchor)) / 2592000)) * 2592000)
$$;
REVOKE ALL ON FUNCTION public.business_update_cycle_start(timestamptz,timestamptz) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.merchant_updates_charge()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m record; cycle_start timestamptz; src text; pid uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('business_update:'||NEW.merchant_id::text, 0));
  SELECT approval_status, COALESCE(is_paused,false) AS paused, COALESCE(approved_at,created_at) AS anchor INTO m FROM public.merchants WHERE id=NEW.merchant_id;
  IF m IS NULL OR m.approval_status<>'approved' OR m.paused THEN
    RAISE EXCEPTION 'BUSINESS_UPDATE_NOT_APPROVED' USING ERRCODE='P0001';
  END IF;
  NEW.created_at := now();

  SELECT p.id INTO pid FROM public.merchant_service_purchases p JOIN public.merchant_market_services s ON s.id=p.service_id
   WHERE p.merchant_id=NEW.merchant_id AND s.entitlement_key='business_update_unlimited' AND p.status='active' AND (p.expires_at IS NULL OR p.expires_at>now())
   ORDER BY p.expires_at DESC NULLS FIRST LIMIT 1;
  IF pid IS NOT NULL THEN
    src := 'unlimited';
  ELSE
    cycle_start := public.business_update_cycle_start(m.anchor, now());
    IF NOT COALESCE(NEW.is_promoted,false) AND NOT EXISTS (SELECT 1 FROM public.merchant_update_usage u WHERE u.merchant_id=NEW.merchant_id AND u.source='free' AND u.used_at>=cycle_start) THEN
      src := 'free';
    ELSE
      SELECT p.id INTO pid FROM public.merchant_service_purchases p JOIN public.merchant_market_services s ON s.id=p.service_id
       WHERE p.merchant_id=NEW.merchant_id AND s.entitlement_key='business_update_credit' AND p.status='active' AND (p.expires_at IS NULL OR p.expires_at>now())
       ORDER BY p.expires_at NULLS LAST, p.created_at, p.id LIMIT 1 FOR UPDATE OF p;
      IF pid IS NULL THEN RAISE EXCEPTION 'BUSINESS_UPDATE_PAYMENT_REQUIRED' USING ERRCODE='P0001'; END IF;
      UPDATE public.merchant_service_purchases SET status='completed' WHERE id=pid;
      src := 'credit';
    END IF;
  END IF;
  NEW.is_promoted := src<>'free';
  INSERT INTO public.merchant_update_usage(update_id,merchant_id,source,purchase_id) VALUES (NEW.id,NEW.merchant_id,src,pid);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.merchant_updates_charge() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER merchant_updates_charge BEFORE INSERT ON public.merchant_updates FOR EACH ROW EXECUTE FUNCTION public.merchant_updates_charge();

CREATE OR REPLACE FUNCTION public.merchant_updates_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NEW.is_hidden IS DISTINCT FROM OLD.is_hidden
     AND NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'superadmin'))
     AND auth.role() <> 'service_role' THEN
    NEW.is_hidden := OLD.is_hidden;
  END IF;
  NEW.id := OLD.id;
  NEW.merchant_id := OLD.merchant_id;
  NEW.is_promoted := OLD.is_promoted;
  NEW.created_at := OLD.created_at;
  NEW.updated_at := now();
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.merchant_updates_sync_feed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE owner uuid;
BEGIN
  PERFORM set_config('app.business_update_sync','true',true);
  IF TG_OP='INSERT' THEN
    SELECT user_id INTO owner FROM public.merchants WHERE id=NEW.merchant_id;
    IF owner IS NOT NULL THEN
      INSERT INTO public.community_posts(author_id,author_name,text,post_kind,category,merchant_id,merchant_update_id,is_hidden,is_promoted,tagged_type,tagged_id,created_at)
      VALUES (owner,'Business',left(NEW.title||E'\n\n'||NEW.body||COALESCE(E'\n\n'||NEW.link_url,''),4000),'update','general',NEW.merchant_id,NEW.id,NEW.is_hidden,NEW.is_promoted,'merchant',NEW.merchant_id,NEW.created_at)
      ON CONFLICT (merchant_update_id) DO NOTHING;
    END IF;
  ELSE
    UPDATE public.community_posts
       SET text=left(NEW.title||E'\n\n'||NEW.body||COALESCE(E'\n\n'||NEW.link_url,''),4000), is_hidden=NEW.is_hidden
     WHERE merchant_update_id=NEW.id;
  END IF;
  PERFORM set_config('app.business_update_sync','false',true);
  RETURN NEW;
END $$;

-- Posting as a business, or as Promoted, is only possible through a Business Update.
CREATE OR REPLACE FUNCTION public.community_posts_business_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF current_setting('app.business_update_sync',true) IS NOT DISTINCT FROM 'true' THEN RETURN NEW; END IF;
  IF TG_OP='INSERT' THEN
    NEW.is_promoted := false;
    IF auth.uid() IS NOT NULL AND NEW.merchant_id IS NOT NULL THEN RAISE EXCEPTION 'Business updates are published from the business profile'; END IF;
  ELSE
    NEW.is_promoted := OLD.is_promoted;
    IF auth.uid() IS NOT NULL AND NEW.merchant_id IS DISTINCT FROM OLD.merchant_id THEN RAISE EXCEPTION 'Business updates are published from the business profile'; END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.community_posts_business_guard() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER community_posts_business_guard BEFORE INSERT OR UPDATE ON public.community_posts FOR EACH ROW EXECUTE FUNCTION public.community_posts_business_guard();

CREATE OR REPLACE FUNCTION public.business_update_status()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE m record; cycle_start timestamptz; plan record; credits integer; free_used boolean;
BEGIN
  SELECT id, approval_status='approved' AND NOT COALESCE(is_paused,false) AS can_post, COALESCE(approved_at,created_at) AS anchor INTO m
    FROM public.merchants WHERE user_id=auth.uid() ORDER BY created_at, id LIMIT 1;
  IF m.id IS NULL THEN RETURN NULL; END IF;
  cycle_start := public.business_update_cycle_start(m.anchor, now());
  free_used := EXISTS (SELECT 1 FROM public.merchant_update_usage u WHERE u.merchant_id=m.id AND u.source='free' AND u.used_at>=cycle_start);
  SELECT count(*) INTO credits FROM public.merchant_service_purchases p JOIN public.merchant_market_services s ON s.id=p.service_id
   WHERE p.merchant_id=m.id AND s.entitlement_key='business_update_credit' AND p.status='active' AND (p.expires_at IS NULL OR p.expires_at>now());
  SELECT p.expires_at, p.auto_renew, p.stripe_payment_method_id IS NOT NULL AS can_renew, p.amount_paid_usd INTO plan
    FROM public.merchant_service_purchases p JOIN public.merchant_market_services s ON s.id=p.service_id
   WHERE p.merchant_id=m.id AND s.entitlement_key='business_update_unlimited' AND p.status='active' AND (p.expires_at IS NULL OR p.expires_at>now())
   ORDER BY p.expires_at DESC NULLS FIRST LIMIT 1;
  RETURN jsonb_build_object('can_post',m.can_post,'free_available',NOT free_used,'next_free_at',cycle_start+interval '720 hours','credits',credits,
    'plan', CASE WHEN FOUND THEN jsonb_build_object('expires_at',plan.expires_at,'auto_renew',plan.auto_renew,'can_renew',plan.can_renew,'price_usd',plan.amount_paid_usd) END);
END $$;
REVOKE ALL ON FUNCTION public.business_update_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.business_update_status() TO authenticated;

CREATE OR REPLACE FUNCTION public.set_business_update_auto_renew(p_enabled boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE pid uuid; pm text;
BEGIN
  SELECT p.id, p.stripe_payment_method_id INTO pid, pm
    FROM public.merchant_service_purchases p JOIN public.merchant_market_services s ON s.id=p.service_id JOIN public.merchants m ON m.id=p.merchant_id
   WHERE m.user_id=auth.uid() AND s.entitlement_key='business_update_unlimited' AND p.status='active' AND p.expires_at>now()
   ORDER BY p.expires_at DESC LIMIT 1 FOR UPDATE OF p;
  IF pid IS NULL OR (p_enabled AND pm IS NULL) THEN RAISE EXCEPTION 'No renewable plan'; END IF;
  UPDATE public.merchant_service_purchases SET auto_renew=p_enabled, renewal_attempts=0 WHERE id=pid;
  RETURN public.business_update_status();
END $$;
REVOKE ALL ON FUNCTION public.set_business_update_auto_renew(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_business_update_auto_renew(boolean) TO authenticated;

-- Single, idempotent record of a card payment, used by payment confirmation and renewals.
CREATE OR REPLACE FUNCTION public.record_business_update_payment(p_merchant_id uuid, p_service_id uuid, p_amount_usd numeric, p_payment_intent_id text, p_customer_id text DEFAULT NULL, p_payment_method_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s record; base timestamptz; new_id uuid; unlimited boolean;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('business_update:'||p_merchant_id::text, 0));
  SELECT id INTO new_id FROM public.merchant_service_purchases WHERE stripe_payment_intent_id=p_payment_intent_id;
  IF new_id IS NOT NULL THEN RETURN jsonb_build_object('id',new_id,'created',false); END IF;
  SELECT id,name,entitlement_key INTO s FROM public.merchant_market_services WHERE id=p_service_id AND entitlement_key IN ('business_update_credit','business_update_unlimited');
  IF s.id IS NULL THEN RAISE EXCEPTION 'Not a Business Update service'; END IF;
  unlimited := s.entitlement_key='business_update_unlimited';
  IF unlimited THEN
    SELECT GREATEST(now(), max(expires_at)) INTO base FROM public.merchant_service_purchases WHERE merchant_id=p_merchant_id AND service_id=s.id AND status='active';
    base := COALESCE(base, now());
    UPDATE public.merchant_service_purchases SET auto_renew=false, status=CASE WHEN status='active' THEN 'completed' ELSE status END
     WHERE merchant_id=p_merchant_id AND service_id=s.id AND (status='active' OR auto_renew);
  END IF;
  INSERT INTO public.merchant_service_purchases(merchant_id,service_id,amount_paid_usd,amount_paid_pawbucks,status,expires_at,stripe_payment_intent_id,auto_renew,stripe_customer_id,stripe_payment_method_id)
  VALUES (p_merchant_id,s.id,p_amount_usd,0,'active',CASE WHEN unlimited THEN base+interval '720 hours' END,p_payment_intent_id,unlimited AND p_payment_method_id IS NOT NULL AND p_customer_id IS NOT NULL,p_customer_id,CASE WHEN unlimited THEN p_payment_method_id END)
  RETURNING id INTO new_id;
  INSERT INTO public.merchant_tax_expenses(merchant_id,category,amount,original_price,savings_amount,description,vendor_name,expense_date,tax_year,is_auto_logged,source_purchase_id)
  VALUES (p_merchant_id,'merchant_market',p_amount_usd,p_amount_usd,0,s.name||' - USD Payment','PawBucks Merchant Market',(now() AT TIME ZONE 'America/New_York')::date,extract(year FROM now() AT TIME ZONE 'America/New_York')::int,true,new_id::text);
  RETURN jsonb_build_object('id',new_id,'created',true);
END $$;
REVOKE ALL ON FUNCTION public.record_business_update_payment(uuid,uuid,numeric,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_business_update_payment(uuid,uuid,numeric,text,text,text) TO service_role;

-- A fully refunded or disputed payment ends what it paid for. Published posts are left alone.
CREATE OR REPLACE FUNCTION public.reverse_business_update_payment(p_payment_intent_id text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  UPDATE public.merchant_service_purchases p SET status=CASE WHEN p.status='active' THEN 'cancelled' ELSE p.status END, auto_renew=false
   FROM public.merchant_market_services s
   WHERE s.id=p.service_id AND s.entitlement_key IN ('business_update_credit','business_update_unlimited') AND p.stripe_payment_intent_id=p_payment_intent_id;
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.reverse_business_update_payment(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reverse_business_update_payment(text) TO service_role;

SELECT cron.schedule('renew-business-update-plans-daily','0 7 * * *',$cron$SELECT private.invoke_edge_function('renew-business-update-plans', jsonb_build_object('scheduled_at', now()));$cron$);