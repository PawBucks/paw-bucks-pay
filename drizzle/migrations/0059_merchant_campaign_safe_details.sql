CREATE OR REPLACE FUNCTION public.get_merchant_campaign_details(p_merchant_id uuid)
RETURNS TABLE(
  campaign_id uuid,
  brand_id uuid,
  name text,
  description text,
  status text,
  pawbucks_per_checkin integer,
  pawbucks_pool integer,
  budget_usd numeric,
  start_date date,
  end_date date,
  campaign_color text,
  campaign_logo_url text,
  targeting_notes text,
  trigger_type text,
  min_purchase_usd numeric,
  enforce_product_gate boolean,
  brand_name text,
  brand_logo_url text,
  brand_description text,
  brand_website_url text,
  brand_status text,
  enrollment_status text
)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT
    c.id,
    c.brand_id,
    c.name,
    c.description,
    c.status,
    c.pawbucks_per_checkin,
    c.pawbucks_pool,
    c.budget_usd,
    c.start_date,
    c.end_date,
    c.campaign_color,
    c.campaign_logo_url,
    c.targeting_notes,
    c.trigger_type,
    c.min_purchase_usd,
    c.enforce_product_gate,
    ba.brand_name,
    ba.logo_url,
    ba.description,
    ba.website_url,
    ba.status,
    (SELECT bcm.status FROM public.brand_campaign_merchants bcm
       WHERE bcm.campaign_id = c.id AND bcm.merchant_id = p_merchant_id
       ORDER BY bcm.updated_at DESC NULLS LAST LIMIT 1)
  FROM public.brand_campaigns c
  JOIN public.brand_accounts ba ON ba.id = c.brand_id
  WHERE (
      (auth.uid() IS NULL AND COALESCE(auth.role(), 'service_role') = 'service_role')
      OR public.user_owns_merchant(p_merchant_id)
      OR ((public.has_role(auth.uid(), 'admin'::app_role) OR public.has_role(auth.uid(), 'superadmin'::app_role))
          AND public.admin_session_verified())
    )
    AND (
      EXISTS (SELECT 1 FROM public.brand_campaign_merchants bcm
              WHERE bcm.campaign_id = c.id AND bcm.merchant_id = p_merchant_id
                AND bcm.status IN ('active','invited'))
      OR EXISTS (SELECT 1 FROM public.brand_campaign_invitations inv
                 WHERE inv.campaign_id = c.id AND inv.merchant_id = p_merchant_id)
      OR EXISTS (SELECT 1 FROM public.brand_campaign_join_requests jr
                 WHERE jr.campaign_id = c.id AND jr.merchant_id = p_merchant_id)
    );
$function$;

REVOKE ALL ON FUNCTION public.get_merchant_campaign_details(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_merchant_campaign_details(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "Merchants can view campaigns they participate in" ON public.brand_campaigns;