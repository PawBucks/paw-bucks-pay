DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname IN (
      'get_spendable_pawbucks','credit_referral_pawbucks','credit_pet_pro_referral_usd','check_welcome_credit_eligibility',
      'claim_pet_fund_spot','aggregate_service_performance','get_locked_pawbucks','get_pawbucks_breakdown',
      'aggregate_search_ranking_stats','release_pet_fund_installment','initialize_pet_fund','aggregate_sponsored_stats',
      'use_pet_fund_credit','redeem_store_locked_pawbucks','aggregate_brand_campaign_daily_stats',
      'aggregate_brand_campaign_hourly_stats','process_referral_subscription_reward','redeem_welcome_credit','credit_branded_pawbucks')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.sig);
  END LOOP;
END $$;

-- Admin-only lookups
CREATE OR REPLACE FUNCTION public.caller_is_platform_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.role() = 'service_role'
      OR public.has_role(auth.uid(), 'admin'::app_role)
      OR public.has_role(auth.uid(), 'superadmin'::app_role)
      OR public.is_superadmin(auth.uid());
$$;
REVOKE EXECUTE ON FUNCTION public.caller_is_platform_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.caller_is_platform_admin() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_monthly_non_partner_pawbucks(p_user_id uuid)
 RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT COALESCE(SUM(amount), 0)::integer
  FROM pawbucks_activity
  WHERE user_id = p_user_id
    AND (p_user_id = auth.uid() OR public.caller_is_platform_admin())
    AND source = 'non-partner'
    AND type = 'earn'
    AND date_trunc('month', created_at AT TIME ZONE COALESCE((SELECT timezone FROM profiles WHERE id = p_user_id),'America/New_York'))
      = date_trunc('month', now() AT TIME ZONE COALESCE((SELECT timezone FROM profiles WHERE id = p_user_id),'America/New_York'))
$function$;

DO $$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.get_underwriting_signals(uuid)'::regprocedure);
  d := regexp_replace(d, 'BEGIN\s+SELECT COUNT\(\*\) INTO v_tx_30d',
    E'BEGIN\n  IF NOT public.caller_is_platform_admin() THEN\n    RAISE EXCEPTION ''Not authorized'' USING ERRCODE = ''42501'';\n  END IF;\n  SELECT COUNT(*) INTO v_tx_30d');
  IF position('caller_is_platform_admin' in d) = 0 THEN RAISE EXCEPTION 'underwriting patch failed'; END IF;
  EXECUTE d;

  d := pg_get_functiondef('public.process_checkin(text,uuid)'::regprocedure);
  d := regexp_replace(d, 'BEGIN\s+SELECT id, business_name INTO v_merchant',
    E'BEGIN\n  IF auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN\n    RETURN QUERY SELECT FALSE, NULL::TEXT, NULL::TEXT, ''You can only check in for yourself''::TEXT, NULL::uuid, NULL::uuid, NULL::uuid;\n    RETURN;\n  END IF;\n  SELECT id, business_name INTO v_merchant');
  IF position('only check in for yourself' in d) = 0 THEN RAISE EXCEPTION 'checkin patch failed'; END IF;
  EXECUTE d;

  d := pg_get_functiondef('public.admin_bulk_grant_branded_pawbucks(uuid,uuid[],integer,uuid,uuid,text)'::regprocedure);
  d := replace(d, 'IF NOT (public.is_superadmin(p_actor_user_id) OR public.has_role(p_actor_user_id, ''superadmin''::app_role)) THEN',
    'IF p_actor_user_id IS DISTINCT FROM auth.uid() OR NOT (public.is_superadmin(auth.uid()) OR public.has_role(auth.uid(), ''superadmin''::app_role)) THEN');
  IF position('IS DISTINCT FROM auth.uid()' in d) = 0 THEN RAISE EXCEPTION 'bulk grant patch failed'; END IF;
  EXECUTE d;

  d := pg_get_functiondef('public.complete_brand_setup(uuid,jsonb)'::regprocedure);
  d := replace(d, 'IF v_brand.user_id IS NOT NULL AND v_brand.user_id <> v_user THEN',
    'IF v_brand.user_id IS NULL OR v_brand.user_id <> v_user THEN');
  IF position('v_brand.user_id IS NULL OR' in d) = 0 THEN RAISE EXCEPTION 'brand setup patch failed'; END IF;
  EXECUTE d;

  -- Self-reported check-in spend requires a matching business-confirmed sale
  d := pg_get_functiondef('public.submit_checkin_purchase(uuid,numeric,integer)'::regprocedure);
  d := replace(d, E'  SELECT s.subscription_tier INTO v_tier',
E'  SELECT c.id, c.amount INTO v_conf_id, v_conf_amount
  FROM merchant_sale_confirmations c
  WHERE c.merchant_id = v_followup.merchant_id
    AND c.status = ''pending''
    AND lower(c.customer_email) = lower((SELECT email FROM auth.users WHERE id = v_user))
    AND c.created_at > now() - interval ''14 days''
  ORDER BY abs(c.amount - v_amount) ASC
  LIMIT 1
  FOR UPDATE;
  IF v_conf_id IS NULL THEN
    RETURN QUERY SELECT FALSE, 0, ''We could not find a confirmed sale from this business yet. Upload your receipt to earn PawBucks for this visit.''::text;
    RETURN;
  END IF;
  v_amount := LEAST(v_amount, v_conf_amount);
  UPDATE merchant_sale_confirmations SET status = ''matched'', updated_at = now() WHERE id = v_conf_id;

  SELECT s.subscription_tier INTO v_tier');
  d := replace(d, E'  v_pb_used integer := GREATEST(COALESCE(p_pawbucks_used, 0), 0);',
    E'  v_pb_used integer := GREATEST(COALESCE(p_pawbucks_used, 0), 0);\n  v_conf_id uuid;\n  v_conf_amount numeric;');
  IF position('v_conf_amount numeric' in d) = 0 OR position('merchant_sale_confirmations' in d) = 0 THEN RAISE EXCEPTION 'checkin purchase patch failed'; END IF;
  EXECUTE d;
END $$;

-- Blocks: policies use a private helper; public function only reveals the caller's own blocks
CREATE SCHEMA IF NOT EXISTS private;
GRANT USAGE ON SCHEMA private TO authenticated, anon;
CREATE OR REPLACE FUNCTION private.community_pair_blocked(other_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS(SELECT 1 FROM public.community_blocks WHERE (blocker_id=auth.uid() AND blocked_id=other_id) OR (blocked_id=auth.uid() AND blocker_id=other_id));
$$;
REVOKE EXECUTE ON FUNCTION private.community_pair_blocked(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.community_pair_blocked(uuid) TO authenticated, anon, service_role;

DO $$
DECLARE r record; q text; c text; stmt text;
BEGIN
  FOR r IN SELECT * FROM pg_policies WHERE schemaname='public' AND (qual ILIKE '%community_is_blocked%' OR with_check ILIKE '%community_is_blocked%') LOOP
    q := replace(r.qual, 'community_is_blocked(', 'private.community_pair_blocked(');
    c := replace(r.with_check, 'community_is_blocked(', 'private.community_pair_blocked(');
    stmt := format('ALTER POLICY %I ON public.%I', r.policyname, r.tablename);
    IF q IS NOT NULL THEN stmt := stmt || ' USING (' || q || ')'; END IF;
    IF c IS NOT NULL THEN stmt := stmt || ' WITH CHECK (' || c || ')'; END IF;
    EXECUTE stmt;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.community_is_blocked(other_id uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$ SELECT EXISTS(SELECT 1 FROM public.community_blocks WHERE blocker_id=auth.uid() AND blocked_id=other_id); $function$;

-- Brand campaigns: owners cannot self-activate or alter funding
CREATE OR REPLACE FUNCTION public.brand_campaigns_guard_owner_update()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.role() = 'service_role' OR public.is_superadmin(auth.uid()) OR public.has_role(auth.uid(), 'superadmin'::app_role) THEN
    RETURN NEW;
  END IF;
  IF NEW.funded_at IS DISTINCT FROM OLD.funded_at
     OR NEW.total_distributed IS DISTINCT FROM OLD.total_distributed
     OR NEW.pawbucks_pool IS DISTINCT FROM OLD.pawbucks_pool THEN
    RAISE EXCEPTION 'Funding fields can only be changed by the platform' USING ERRCODE = '42501';
  END IF;
  IF NEW.status = 'active' AND OLD.status IS DISTINCT FROM 'active' AND NEW.funded_at IS NULL THEN
    RAISE EXCEPTION 'Campaign must be paid before it can be activated' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_brand_campaigns_guard_owner_update ON public.brand_campaigns;
CREATE TRIGGER trg_brand_campaigns_guard_owner_update BEFORE UPDATE ON public.brand_campaigns
FOR EACH ROW EXECUTE FUNCTION public.brand_campaigns_guard_owner_update();

CREATE OR REPLACE FUNCTION public.brand_campaigns_guard_owner_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.role() = 'service_role' OR public.is_superadmin(auth.uid()) OR public.has_role(auth.uid(), 'superadmin'::app_role) THEN
    RETURN NEW;
  END IF;
  IF NEW.status = 'active' THEN NEW.status := 'draft'; END IF;
  NEW.funded_at := NULL;
  NEW.total_distributed := 0;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_brand_campaigns_guard_owner_insert ON public.brand_campaigns;
CREATE TRIGGER trg_brand_campaigns_guard_owner_insert BEFORE INSERT ON public.brand_campaigns
FOR EACH ROW EXECUTE FUNCTION public.brand_campaigns_guard_owner_insert();

-- Symptom triage: AI urgency only set by the platform
CREATE OR REPLACE FUNCTION public.symptom_triage_guard_ai_fields()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF auth.role() = 'service_role' THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.ai_urgency_score := NULL;
    NEW.ai_urgency_level := NULL;
  ELSE
    NEW.ai_urgency_score := OLD.ai_urgency_score;
    NEW.ai_urgency_level := OLD.ai_urgency_level;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_symptom_triage_guard_ai_fields ON public.symptom_triage_assessments;
CREATE TRIGGER trg_symptom_triage_guard_ai_fields BEFORE INSERT OR UPDATE ON public.symptom_triage_assessments
FOR EACH ROW EXECUTE FUNCTION public.symptom_triage_guard_ai_fields();