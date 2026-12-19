-- True when the caller has completed two-step verification, or has none set up.
CREATE OR REPLACE FUNCTION public.admin_session_verified()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((auth.jwt() ->> 'aal') = 'aal2', false)
      OR NOT EXISTS (
        SELECT 1 FROM auth.mfa_factors f
        WHERE f.user_id = auth.uid() AND f.status = 'verified'
      );
$$;
REVOKE EXECUTE ON FUNCTION public.admin_session_verified() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_session_verified() TO authenticated, service_role;

-- pet_profiles
DROP POLICY IF EXISTS "Admins can view all pet profiles" ON public.pet_profiles;
CREATE POLICY "Admins can view all pet profiles" ON public.pet_profiles
  FOR SELECT TO authenticated
  USING ((public.has_role(auth.uid(), 'admin'::app_role) OR public.has_role(auth.uid(), 'superadmin'::app_role))
         AND (SELECT public.admin_session_verified()));

-- petfest_rsvps
ALTER POLICY "Admins can view all RSVPs" ON public.petfest_rsvps
  USING (public.has_role(auth.uid(), 'admin'::app_role) AND (SELECT public.admin_session_verified()));
ALTER POLICY "Superadmins can view all RSVPs" ON public.petfest_rsvps
  USING (public.is_superadmin(auth.uid()) AND (SELECT public.admin_session_verified()));

-- petfest_vendor_applications
ALTER POLICY "Admins manage vendor applications" ON public.petfest_vendor_applications
  USING ((public.has_role(auth.uid(), 'admin'::app_role) OR public.has_role(auth.uid(), 'superadmin'::app_role))
         AND (SELECT public.admin_session_verified()))
  WITH CHECK ((public.has_role(auth.uid(), 'admin'::app_role) OR public.has_role(auth.uid(), 'superadmin'::app_role))
         AND (SELECT public.admin_session_verified()));

-- pet_store_items
ALTER POLICY "Admins can view all items" ON public.pet_store_items
  USING ((public.has_role(auth.uid(), 'admin'::app_role) OR public.is_superadmin(auth.uid()))
         AND (SELECT public.admin_session_verified()));
ALTER POLICY "Admins can update items" ON public.pet_store_items
  USING ((public.has_role(auth.uid(), 'admin'::app_role) OR public.is_superadmin(auth.uid()))
         AND (SELECT public.admin_session_verified()));
ALTER POLICY "Admins can delete items" ON public.pet_store_items
  USING ((public.has_role(auth.uid(), 'admin'::app_role) OR public.is_superadmin(auth.uid()))
         AND (SELECT public.admin_session_verified()));
ALTER POLICY "Admins can insert items" ON public.pet_store_items
  WITH CHECK ((public.has_role(auth.uid(), 'admin'::app_role) OR public.is_superadmin(auth.uid()))
         AND (SELECT public.admin_session_verified()));

-- merchant_market_services
DROP POLICY IF EXISTS "Admins can manage merchant services" ON public.merchant_market_services;
CREATE POLICY "Admins can manage merchant services" ON public.merchant_market_services
  FOR ALL TO authenticated
  USING ((public.has_role(auth.uid(), 'admin'::app_role) OR public.has_role(auth.uid(), 'superadmin'::app_role))
         AND (SELECT public.admin_session_verified()))
  WITH CHECK ((public.has_role(auth.uid(), 'admin'::app_role) OR public.has_role(auth.uid(), 'superadmin'::app_role))
         AND (SELECT public.admin_session_verified()));

-- platform_settings: the pet-owner rewards switch is SuperAdmin-only
ALTER POLICY "Admins can manage settings" ON public.platform_settings
  USING (public.has_role(auth.uid(), 'superadmin'::app_role)
         OR (public.has_role(auth.uid(), 'admin'::app_role) AND key <> 'pet_owner_pawbucks_earning_enabled'))
  WITH CHECK (public.has_role(auth.uid(), 'superadmin'::app_role)
         OR (public.has_role(auth.uid(), 'admin'::app_role) AND key <> 'pet_owner_pawbucks_earning_enabled'));

-- merchant_service_purchases: purchases are recorded server-side only
DROP POLICY IF EXISTS "Merchants can create purchases" ON public.merchant_service_purchases;