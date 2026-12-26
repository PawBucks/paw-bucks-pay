-- ===== Inventory restores sum duplicate lines =====
CREATE OR REPLACE FUNCTION public.restore_transaction_inventory(p_transaction_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  UPDATE public.pet_store_items psi
  SET stock_quantity = COALESCE(psi.stock_quantity, 0) + t.qty
  FROM (
    SELECT ti.source_id, SUM(ti.quantity)::int AS qty
    FROM public.transaction_items ti
    WHERE ti.transaction_id = p_transaction_id
      AND ti.source_type = 'pet_store_item'
      AND ti.source_id IS NOT NULL
      AND ti.inventory_decremented = true
    GROUP BY ti.source_id
  ) t
  WHERE psi.id = t.source_id
    AND psi.stock_quantity IS NOT NULL;

  UPDATE public.transaction_items
  SET inventory_decremented = false
  WHERE transaction_id = p_transaction_id
    AND source_type = 'pet_store_item'
    AND inventory_decremented = true;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.restore_transaction_inventory(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.restore_transaction_inventory(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.cancel_pos_sale(_sale_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _s record;
BEGIN
  SELECT s.* INTO _s FROM merchant_pos_sales s JOIN merchants m ON m.id = s.merchant_id WHERE s.id = _sale_id AND m.user_id = auth.uid() FOR UPDATE OF s;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF _s.status <> 'awaiting_payment' THEN RAISE EXCEPTION 'Only unpaid sales can be cancelled'; END IF;
  UPDATE merchant_pos_items i SET stock_quantity = i.stock_quantity + li.qty, updated_at = now()
  FROM (
    SELECT item_id, SUM(quantity)::int AS qty
    FROM merchant_pos_sale_items
    WHERE sale_id = _sale_id AND item_id IS NOT NULL
    GROUP BY item_id
  ) li
  WHERE li.item_id = i.id AND i.stock_quantity IS NOT NULL;
  UPDATE merchant_pos_sales SET status = 'cancelled' WHERE id = _sale_id;
END $function$;

-- ===== Backend-only reward release =====
REVOKE EXECUTE ON FUNCTION public.release_referrer_bonus(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_referrer_bonus(uuid) TO service_role;

-- ===== Identity-bound helper functions =====
CREATE OR REPLACE FUNCTION public.is_user_banned(_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN auth.uid() IS NULL
      OR _user_id = auth.uid()
      OR public.has_role(auth.uid(), 'admin'::app_role)
      OR public.has_role(auth.uid(), 'superadmin'::app_role)
    THEN COALESCE((SELECT is_banned FROM public.profiles WHERE id = _user_id), false)
    ELSE false
  END
$function$;

CREATE OR REPLACE FUNCTION public.user_owns_brand_campaign(_user_id uuid, _campaign_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.brand_campaigns bc
    JOIN public.brand_accounts ba ON ba.id = bc.brand_id
    WHERE bc.id = _campaign_id AND ba.user_id = _user_id
      AND (_user_id = auth.uid()
           OR (auth.uid() IS NULL AND COALESCE(auth.role(), 'service_role') = 'service_role'))
  );
$function$;

CREATE OR REPLACE FUNCTION public.user_participates_in_campaign(_user_id uuid, _campaign_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.brand_campaign_merchants bcm
    JOIN public.merchants m ON m.id = bcm.merchant_id
    WHERE bcm.campaign_id = _campaign_id AND m.user_id = _user_id
      AND bcm.status IN ('active', 'invited')
      AND (_user_id = auth.uid()
           OR (auth.uid() IS NULL AND COALESCE(auth.role(), 'service_role') = 'service_role'))
  );
$function$;

-- Merchants only see their own campaign responses; analytics needs the second sign-in step
DO $do$
DECLARE v_def text; v_new text;
BEGIN
  v_def := pg_get_functiondef('public.get_available_brand_campaigns(uuid)'::regprocedure);
  v_new := replace(v_def,
    'WHERE c.status IN (''active'',''paused'')',
    'WHERE (COALESCE(auth.role(), ''service_role'') = ''service_role''
         OR public.user_owns_merchant(p_merchant_id)
         OR public.has_role(auth.uid(), ''admin''::app_role)
         OR public.has_role(auth.uid(), ''superadmin''::app_role))
    AND c.status IN (''active'',''paused'')');
  IF v_new = v_def THEN RAISE EXCEPTION 'get_available_brand_campaigns: expected text not found'; END IF;
  EXECUTE v_new;

  v_def := pg_get_functiondef('public.get_admin_analytics()'::regprocedure);
  v_new := replace(v_def,
    'IF auth.uid() IS NULL OR NOT public.is_superadmin(auth.uid()) THEN',
    'IF auth.uid() IS NULL OR NOT public.is_superadmin(auth.uid()) OR NOT public.admin_session_verified() THEN');
  IF v_new = v_def THEN RAISE EXCEPTION 'get_admin_analytics: expected text not found'; END IF;
  EXECUTE v_new;
END
$do$;

-- ===== Admin policies require the second sign-in step =====
DROP POLICY IF EXISTS "Admins can view all profiles" ON public.profiles;
CREATE POLICY "Admins can view all profiles" ON public.profiles FOR SELECT TO authenticated
  USING ((public.has_role((select auth.uid()), 'admin'::app_role) OR public.has_role((select auth.uid()), 'superadmin'::app_role))
         AND (select public.admin_session_verified()));

DROP POLICY IF EXISTS "Admins can update user types" ON public.profiles;
CREATE POLICY "Admins can update user types" ON public.profiles FOR UPDATE TO authenticated
  USING ((public.has_role((select auth.uid()), 'admin'::app_role) OR public.has_role((select auth.uid()), 'superadmin'::app_role))
         AND (select public.admin_session_verified()))
  WITH CHECK ((select auth.uid()) = id);

DROP POLICY IF EXISTS "Users can update their own profile" ON public.profiles;
CREATE POLICY "Users can update their own profile" ON public.profiles FOR UPDATE TO authenticated
  USING ((select auth.uid()) = id AND COALESCE(is_banned, false) = false)
  WITH CHECK ((select auth.uid()) = id AND COALESCE(is_banned, false) = false);

DROP POLICY IF EXISTS "Admins can manage all purchases" ON public.merchant_service_purchases;
CREATE POLICY "Admins can manage all purchases" ON public.merchant_service_purchases FOR ALL TO authenticated
  USING ((public.has_role((select auth.uid()), 'admin'::app_role) OR public.has_role((select auth.uid()), 'superadmin'::app_role))
         AND (select public.admin_session_verified()))
  WITH CHECK ((public.has_role((select auth.uid()), 'admin'::app_role) OR public.has_role((select auth.uid()), 'superadmin'::app_role))
         AND (select public.admin_session_verified()));

DROP POLICY IF EXISTS "Admins can manage settings" ON public.platform_settings;
CREATE POLICY "Admins can manage settings" ON public.platform_settings FOR ALL TO authenticated
  USING ((public.has_role((select auth.uid()), 'superadmin'::app_role)
          OR (public.has_role((select auth.uid()), 'admin'::app_role) AND key <> 'pet_owner_pawbucks_earning_enabled'))
         AND (select public.admin_session_verified()))
  WITH CHECK ((public.has_role((select auth.uid()), 'superadmin'::app_role)
          OR (public.has_role((select auth.uid()), 'admin'::app_role) AND key <> 'pet_owner_pawbucks_earning_enabled'))
         AND (select public.admin_session_verified()));

DROP POLICY IF EXISTS "Admins can view settings" ON public.platform_settings;
CREATE POLICY "Admins can view settings" ON public.platform_settings FOR SELECT TO authenticated
  USING ((public.has_role((select auth.uid()), 'admin'::app_role) OR public.has_role((select auth.uid()), 'superadmin'::app_role))
         AND (select public.admin_session_verified()));

DROP POLICY IF EXISTS "Admins can manage badge promotions" ON public.badge_promotions;
CREATE POLICY "Admins can manage badge promotions" ON public.badge_promotions FOR ALL TO authenticated
  USING ((public.has_role((select auth.uid()), 'admin'::app_role) OR public.has_role((select auth.uid()), 'superadmin'::app_role))
         AND (select public.admin_session_verified()))
  WITH CHECK ((public.has_role((select auth.uid()), 'admin'::app_role) OR public.has_role((select auth.uid()), 'superadmin'::app_role))
         AND (select public.admin_session_verified()));

DROP POLICY IF EXISTS "Admins can manage badge promotion items" ON public.badge_promotion_items;
CREATE POLICY "Admins can manage badge promotion items" ON public.badge_promotion_items FOR ALL TO authenticated
  USING ((public.has_role((select auth.uid()), 'admin'::app_role) OR public.has_role((select auth.uid()), 'superadmin'::app_role))
         AND (select public.admin_session_verified()))
  WITH CHECK ((public.has_role((select auth.uid()), 'admin'::app_role) OR public.has_role((select auth.uid()), 'superadmin'::app_role))
         AND (select public.admin_session_verified()));

-- ===== Public catalog only shows active collections =====
DROP POLICY IF EXISTS "Anyone can view badge collections" ON public.badge_collections;
CREATE POLICY "Anyone can view badge collections" ON public.badge_collections FOR SELECT
  USING (is_active = true);

-- ===== Brand campaigns =====
-- Responses go through respond_to_brand_campaign_invitation / respond_to_brand_campaign_join_request only
DROP POLICY IF EXISTS "Merchants update their invitation responses" ON public.brand_campaign_invitations;
DROP POLICY IF EXISTS "Brand owners respond to join requests" ON public.brand_campaign_join_requests;
DROP POLICY IF EXISTS "Participating merchants view hourly stats" ON public.brand_campaign_hourly_stats;

CREATE OR REPLACE FUNCTION public.brand_campaigns_guard_owner_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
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
  IF NEW.total_redeemed IS DISTINCT FROM OLD.total_redeemed
     OR NEW.total_checkins IS DISTINCT FROM OLD.total_checkins THEN
    RAISE EXCEPTION 'Campaign totals can only be changed by the platform' USING ERRCODE = '42501';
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

-- ===== Booking answers: businesses read only =====
DROP POLICY IF EXISTS "Merchants can view answers for their bookings" ON public.booking_intake_answers;
CREATE POLICY "Merchants can view answers for their bookings" ON public.booking_intake_answers FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.service_bookings sb
                 WHERE sb.id = booking_intake_answers.booking_id AND public.user_owns_merchant(sb.merchant_id)));

-- ===== Accountant activity must belong to the inviting business =====
DROP POLICY IF EXISTS "Accountants can log their own activity" ON public.accountant_activity_log;
CREATE POLICY "Accountants can log their own activity" ON public.accountant_activity_log FOR INSERT TO authenticated
  WITH CHECK (public.current_user_email_confirmed() AND EXISTS (
    SELECT 1 FROM public.accountant_invitations ai
    WHERE ai.id = accountant_activity_log.invitation_id
      AND ai.merchant_id = accountant_activity_log.merchant_id
      AND ai.accountant_email = public.get_current_user_email()
      AND ai.status = 'accepted'
      AND ai.expires_at > now()));

-- ===== Shared accounts =====
CREATE OR REPLACE FUNCTION public.shared_account_members_guard_acceptance()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.status = 'accepted' AND OLD.status IS DISTINCT FROM 'accepted' THEN
    -- Only the account owner can restore access after an invitation was declined.
    IF auth.uid() IS NOT NULL AND auth.uid() IS DISTINCT FROM OLD.owner_id AND OLD.status <> 'pending' THEN
      RAISE EXCEPTION 'This invitation is no longer open' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = OLD.owner_id AND p.is_banned = true) THEN
      RAISE EXCEPTION 'This invitation is no longer available' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $function$;
REVOKE EXECUTE ON FUNCTION public.shared_account_members_guard_acceptance() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_shared_account_members_guard_acceptance ON public.shared_account_members;
CREATE TRIGGER trg_shared_account_members_guard_acceptance
  BEFORE UPDATE ON public.shared_account_members
  FOR EACH ROW EXECUTE FUNCTION public.shared_account_members_guard_acceptance();

-- ===== Store Rewards funding reversal (refunds and disputes) =====
CREATE OR REPLACE FUNCTION public.reverse_store_rewards_funding(p_payment_intent_id text, p_total_reversed_cents bigint, p_reason text DEFAULT 'refund')
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_merchant uuid;
  v_topup bigint;
  v_already bigint;
  v_delta bigint;
  v_balance bigint;
  v_taken bigint;
BEGIN
  IF p_payment_intent_id IS NULL OR COALESCE(p_total_reversed_cents, 0) <= 0 THEN
    RETURN jsonb_build_object('applied', false, 'reason', 'invalid');
  END IF;

  SELECT merchant_id, amount_cents INTO v_merchant, v_topup
  FROM public.merchant_store_rewards_funding_activity
  WHERE stripe_payment_intent_id = p_payment_intent_id AND type = 'topup'
  ORDER BY created_at
  LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('applied', false, 'reason', 'not_store_rewards');
  END IF;

  SELECT balance_cents INTO v_balance
  FROM public.merchant_store_rewards_wallet
  WHERE merchant_id = v_merchant
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('applied', false, 'reason', 'no_wallet');
  END IF;

  SELECT COALESCE(SUM(ABS(amount_cents)), 0) INTO v_already
  FROM public.merchant_store_rewards_funding_activity
  WHERE merchant_id = v_merchant
    AND stripe_payment_intent_id = p_payment_intent_id
    AND type = 'refund';

  v_delta := LEAST(p_total_reversed_cents, v_topup) - v_already;
  IF v_delta <= 0 THEN
    RETURN jsonb_build_object('applied', true, 'reversed_cents', 0, 'duplicate', true);
  END IF;

  v_taken := LEAST(v_balance, v_delta);

  UPDATE public.merchant_store_rewards_wallet
  SET balance_cents = balance_cents - v_taken,
      lifetime_funded_cents = GREATEST(lifetime_funded_cents - v_delta, 0)
  WHERE merchant_id = v_merchant;

  INSERT INTO public.merchant_store_rewards_funding_activity
    (merchant_id, type, amount_cents, stripe_payment_intent_id, description)
  VALUES (v_merchant, 'refund', -v_delta, p_payment_intent_id,
    CASE WHEN p_reason = 'dispute' THEN 'Funding reversed: payment disputed' ELSE 'Funding reversed: payment refunded' END
    || CASE WHEN v_taken < v_delta
         THEN ' (' || to_char((v_delta - v_taken) / 100.0, 'FM999999990.00') || ' USD already issued as rewards)'
         ELSE '' END);

  RETURN jsonb_build_object('applied', true, 'reversed_cents', v_delta, 'removed_from_balance_cents', v_taken,
                            'shortfall_cents', v_delta - v_taken);
END $function$;
REVOKE EXECUTE ON FUNCTION public.reverse_store_rewards_funding(text, bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reverse_store_rewards_funding(text, bigint, text) TO service_role;