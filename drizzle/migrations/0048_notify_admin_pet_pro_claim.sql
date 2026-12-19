CREATE OR REPLACE FUNCTION public.notify_admin_pet_pro_claim_insert() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status = 'pending' THEN
    PERFORM private.invoke_edge_function('notify-pet-pro-claim', jsonb_build_object('claim_id', NEW.id));
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Pet Pro claim email dispatch failed for claim % (SQLSTATE %)', NEW.id, SQLSTATE;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.notify_admin_pet_pro_claim_insert() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_admin_pet_pro_claim_insert() TO service_role;
CREATE TRIGGER pet_pro_claim_admin_email AFTER INSERT ON public.pet_pro_claims FOR EACH ROW EXECUTE FUNCTION public.notify_admin_pet_pro_claim_insert();