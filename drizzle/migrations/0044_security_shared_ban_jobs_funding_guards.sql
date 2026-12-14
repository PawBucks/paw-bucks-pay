CREATE OR REPLACE FUNCTION public.is_shared_member_of(owner_user_id uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM shared_account_members
    WHERE member_id = auth.uid() AND owner_id = owner_user_id AND status = 'accepted'
  ) AND NOT public.is_user_banned(auth.uid())
$$;

REVOKE EXECUTE ON FUNCTION public.expire_pawbucks() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.vest_pending_pawbucks() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.expire_unused_pet_fund_credits() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_pawbucks() TO service_role;
GRANT EXECUTE ON FUNCTION public.vest_pending_pawbucks() TO service_role;
GRANT EXECUTE ON FUNCTION public.expire_unused_pet_fund_credits() TO service_role;

CREATE OR REPLACE FUNCTION public.admin_grant_branded_pawbucks(p_campaign_id uuid, p_user_id uuid, p_amount integer, p_description text DEFAULT 'Admin manual grant'::text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_admin uuid := auth.uid();
  v_is_admin boolean;
  v_campaign record;
  v_remaining integer;
  v_existing_ledger record;
BEGIN
  IF v_admin IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = v_admin AND role IN ('admin','superadmin')) INTO v_is_admin;
  IF NOT v_is_admin THEN RAISE EXCEPTION 'Unauthorized: admin access required'; END IF;
  IF p_user_id = v_admin THEN
    RETURN jsonb_build_object('success', false, 'error', 'Admins cannot grant branded PawBucks to themselves');
  END IF;
  IF p_amount <= 0 THEN RETURN jsonb_build_object('success', false, 'error', 'Amount must be positive'); END IF;

  SELECT * INTO v_campaign FROM public.brand_campaigns WHERE id = p_campaign_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'error', 'Campaign not found'); END IF;

  v_remaining := v_campaign.pawbucks_pool - v_campaign.total_distributed;
  IF v_remaining < p_amount THEN
    RETURN jsonb_build_object('success', false, 'error', 'Insufficient pool. Remaining: ' || v_remaining);
  END IF;

  INSERT INTO public.branded_pawbucks_activity (campaign_id, user_id, type, amount, description)
  VALUES (p_campaign_id, p_user_id, 'earn', p_amount, p_description);

  SELECT * INTO v_existing_ledger FROM public.branded_pawbucks_ledger WHERE campaign_id = p_campaign_id AND user_id = p_user_id;
  IF FOUND THEN
    UPDATE public.branded_pawbucks_ledger SET balance = balance + p_amount, total_earned = total_earned + p_amount, updated_at = now()
    WHERE id = v_existing_ledger.id;
  ELSE
    INSERT INTO public.branded_pawbucks_ledger (campaign_id, user_id, balance, total_earned) VALUES (p_campaign_id, p_user_id, p_amount, p_amount);
  END IF;

  UPDATE public.brand_campaigns SET total_distributed = total_distributed + p_amount, updated_at = now() WHERE id = p_campaign_id;

  INSERT INTO public.notifications (user_id, title, message, category)
  VALUES (p_user_id, '🎁 Branded PawBucks Awarded',
    'You received ' || p_amount || ' branded PawBucks from ' ||
      COALESCE((SELECT brand_name FROM public.brand_accounts WHERE id = v_campaign.brand_id), 'a brand') || '.',
    'promotional');

  INSERT INTO public.audit_logs (admin_id, action, entity_type, entity_id, changes)
  VALUES (v_admin, 'ADMIN_GRANT_BRANDED_PB', 'brand_campaign', p_campaign_id,
          jsonb_build_object('user_id', p_user_id, 'amount', p_amount, 'description', p_description));

  RETURN jsonb_build_object('success', true, 'amount', p_amount);
END;
$function$;

CREATE OR REPLACE FUNCTION public.brand_campaigns_guard_owner_insert()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.role() = 'service_role' OR public.is_superadmin(auth.uid()) OR public.has_role(auth.uid(), 'superadmin'::app_role) THEN
    RETURN NEW;
  END IF;
  IF NEW.status = 'active' THEN NEW.status := 'draft'; END IF;
  NEW.funded_at := NULL;
  NEW.total_distributed := 0;
  NEW.admin_invoice_id := NULL;
  NEW.pawbucks_pool := floor(COALESCE(NEW.budget_usd, 0) * 1000)::integer;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.brand_campaigns_guard_owner_update()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.role() = 'service_role' OR public.is_superadmin(auth.uid()) OR public.has_role(auth.uid(), 'superadmin'::app_role) THEN
    RETURN NEW;
  END IF;
  IF NEW.funded_at IS DISTINCT FROM OLD.funded_at
     OR NEW.total_distributed IS DISTINCT FROM OLD.total_distributed
     OR NEW.pawbucks_pool IS DISTINCT FROM OLD.pawbucks_pool
     OR NEW.admin_invoice_id IS DISTINCT FROM OLD.admin_invoice_id
     OR NEW.funding_method IS DISTINCT FROM OLD.funding_method THEN
    RAISE EXCEPTION 'Funding fields can only be changed by the platform' USING ERRCODE = '42501';
  END IF;
  IF NEW.budget_usd IS DISTINCT FROM OLD.budget_usd THEN
    IF OLD.funded_at IS NOT NULL THEN
      RAISE EXCEPTION 'Budget cannot change after the campaign is paid' USING ERRCODE = '42501';
    END IF;
    NEW.pawbucks_pool := floor(COALESCE(NEW.budget_usd, 0) * 1000)::integer;
  END IF;
  IF NEW.status = 'active' AND OLD.status IS DISTINCT FROM 'active' AND NEW.funded_at IS NULL THEN
    RAISE EXCEPTION 'Campaign must be paid before it can be activated' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.service_bookings_pin_payment_method()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role'
     AND NEW.stripe_payment_method_id IS DISTINCT FROM OLD.stripe_payment_method_id THEN
    NEW.stripe_payment_method_id := OLD.stripe_payment_method_id;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.service_bookings_pin_payment_method() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS service_bookings_pin_payment_method ON public.service_bookings;
CREATE TRIGGER service_bookings_pin_payment_method BEFORE UPDATE ON public.service_bookings
FOR EACH ROW EXECUTE FUNCTION public.service_bookings_pin_payment_method();

ALTER TABLE public.petfest_rsvps ADD COLUMN IF NOT EXISTS confirmation_sent_at timestamptz;