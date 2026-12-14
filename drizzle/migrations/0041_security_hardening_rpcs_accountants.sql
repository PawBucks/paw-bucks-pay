REVOKE EXECUTE ON FUNCTION public.consume_pet_pro_referral_credit(uuid,integer,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_pet_pro_referral_credit(uuid,integer,text,text) TO service_role;
REVOKE EXECUTE ON FUNCTION public.recompute_pawbucks_wallet(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recompute_pawbucks_wallet(uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public.issue_welcome_credit(uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_welcome_credit(uuid,text,text) TO service_role;
REVOKE EXECUTE ON FUNCTION public.compute_brand_redeemable_cents(uuid,uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compute_brand_redeemable_cents(uuid,uuid,jsonb) TO service_role;
REVOKE EXECUTE ON FUNCTION public.redeem_branded_pawbucks(uuid,uuid,integer,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.redeem_branded_pawbucks(uuid,uuid,integer,uuid,text) TO service_role;
REVOKE EXECUTE ON FUNCTION public.get_user_vet_ids(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_vet_ids(uuid) TO service_role;

CREATE SCHEMA IF NOT EXISTS private;
ALTER FUNCTION public.get_merchant_analytics(uuid) SET SCHEMA private;
REVOKE EXECUTE ON FUNCTION private.get_merchant_analytics(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_merchant_analytics(p_merchant_id uuid)
RETURNS TABLE(total_sales numeric, transaction_count bigint, total_customers bigint, total_earnings numeric, total_cashback numeric, total_pawbucks_received numeric, avg_transaction_amount numeric, total_fees numeric, refunded_transactions bigint, refunded_amount numeric)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF COALESCE(auth.jwt()->>'role','') <> 'service_role'
     AND NOT EXISTS (SELECT 1 FROM public.merchants m WHERE m.id = p_merchant_id AND m.user_id = auth.uid())
     AND NOT public.caller_is_platform_admin() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  RETURN QUERY SELECT * FROM private.get_merchant_analytics(p_merchant_id);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.get_merchant_analytics(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_merchant_analytics(uuid) TO authenticated, service_role;

DO $do$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.admin_bulk_grant_branded_pawbucks(uuid,uuid[],integer,uuid,uuid,text)'::regprocedure);
  d := replace(d, '  IF p_amount IS NULL OR p_amount <= 0 THEN',
    '  IF auth.uid() = ANY(p_user_ids) THEN
    RETURN jsonb_build_object(''success'', false, ''error'', ''You cannot grant rewards to yourself'');
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN');
  IF position('grant rewards to yourself' in d) = 0 THEN RAISE EXCEPTION 'patch failed'; END IF;
  EXECUTE d;
END $do$;

DROP POLICY IF EXISTS "Accountants can update their own notes" ON public.accountant_expense_notes;
CREATE POLICY "Accountants can update their own notes" ON public.accountant_expense_notes FOR UPDATE TO authenticated
USING (public.current_user_email_confirmed() AND invitation_id IN (SELECT ai.id FROM public.accountant_invitations ai WHERE ai.accountant_email = public.get_current_user_email() AND ai.status = 'accepted' AND ai.expires_at > now()))
WITH CHECK (public.current_user_email_confirmed() AND invitation_id IN (SELECT ai.id FROM public.accountant_invitations ai WHERE ai.accountant_email = public.get_current_user_email() AND ai.status = 'accepted' AND ai.expires_at > now()));

DROP POLICY IF EXISTS "Accountants can view notes on their assigned expenses" ON public.accountant_expense_notes;
CREATE POLICY "Accountants can view notes on their assigned expenses" ON public.accountant_expense_notes FOR SELECT TO authenticated
USING ((public.current_user_email_confirmed() AND invitation_id IN (SELECT ai.id FROM public.accountant_invitations ai WHERE ai.accountant_email = public.get_current_user_email() AND ai.status = 'accepted' AND ai.expires_at > now()))
  OR invitation_id IN (SELECT ai.id FROM public.accountant_invitations ai WHERE ai.merchant_id IN (SELECT m.id FROM public.merchants m WHERE m.user_id = auth.uid())));

DROP POLICY IF EXISTS "Accountants can view their activity logs" ON public.accountant_activity_log;
CREATE POLICY "Accountants can view their activity logs" ON public.accountant_activity_log FOR SELECT TO authenticated
USING ((public.current_user_email_confirmed() AND invitation_id IN (SELECT ai.id FROM public.accountant_invitations ai WHERE ai.accountant_email = public.get_current_user_email() AND ai.status = 'accepted' AND ai.expires_at > now()))
  OR merchant_id IN (SELECT m.id FROM public.merchants m WHERE m.user_id = auth.uid()));