CREATE OR REPLACE FUNCTION public.brand_campaigns_guard_owner_update()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
  IF NEW.status = 'active' AND OLD.status IS DISTINCT FROM 'active' AND NEW.funded_at IS NULL THEN
    RAISE EXCEPTION 'Campaign must be paid before it can be activated' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.brand_campaigns_guard_owner_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.role() = 'service_role' OR public.is_superadmin(auth.uid()) OR public.has_role(auth.uid(), 'superadmin'::app_role) THEN
    RETURN NEW;
  END IF;
  IF NEW.status = 'active' THEN NEW.status := 'draft'; END IF;
  NEW.funded_at := NULL;
  NEW.total_distributed := 0;
  NEW.admin_invoice_id := NULL;
  RETURN NEW;
END $$;