CREATE INDEX IF NOT EXISTS public_pet_pros_name_trgm_idx ON public.public_pet_pros USING gin (business_name extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS public_pet_pros_address_trgm_idx ON public.public_pet_pros USING gin (address extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS public_pet_pros_name_id_idx ON public.public_pet_pros (business_name, id);
CREATE INDEX IF NOT EXISTS public_pet_pros_created_id_idx ON public.public_pet_pros (created_at DESC, id);
CREATE INDEX IF NOT EXISTS public_pet_pros_category_idx ON public.public_pet_pros (category);
CREATE INDEX IF NOT EXISTS public_pet_pros_name_key_idx ON public.public_pet_pros (lower(btrim(business_name)));

-- Returns the positions (0-based) of candidate rows that are already listed.
-- Each candidate: { business_name, address, source_key, google_place_id }.
CREATE OR REPLACE FUNCTION public.find_listed_pet_pros(p_rows jsonb)
RETURNS integer[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result integer[];
BEGIN
  IF NOT public.caller_is_platform_admin() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) > 1000 THEN
    RAISE EXCEPTION 'Send between 0 and 1000 rows' USING ERRCODE = '22023';
  END IF;

  SELECT coalesce(array_agg(c.idx ORDER BY c.idx), '{}')
  INTO v_result
  FROM (
    SELECT (t.ord - 1)::int AS idx,
           lower(btrim(coalesce(t.e->>'business_name', ''))) AS n,
           lower(btrim(coalesce(t.e->>'address', ''))) AS a,
           t.e->>'source_key' AS sk,
           nullif(t.e->>'google_place_id', '') AS gp
    FROM jsonb_array_elements(p_rows) WITH ORDINALITY AS t(e, ord)
  ) c
  WHERE EXISTS (SELECT 1 FROM public.public_pet_pros p WHERE p.source_key = c.sk)
     OR (c.gp IS NOT NULL AND EXISTS (SELECT 1 FROM public.public_pet_pros p WHERE p.google_place_id = c.gp))
     OR EXISTS (
          SELECT 1 FROM public.public_pet_pros p
          WHERE lower(btrim(p.business_name)) = c.n
            AND lower(btrim(coalesce(p.address, ''))) = c.a
            AND NOT p.is_hidden AND p.reuse_confirmed
            AND p.linked_merchant_id IS NULL AND p.linked_vet_id IS NULL)
     OR EXISTS (
          SELECT 1 FROM public.merchants_public m
          WHERE lower(btrim(coalesce(m.business_name, ''))) = c.n
            AND lower(btrim(coalesce(m.address, ''))) = c.a)
     OR EXISTS (
          SELECT 1 FROM public.partner_vets_public v
          WHERE lower(btrim(coalesce(nullif(v.clinic_name, ''), nullif(v.name, ''), 'Veterinary clinic'))) = c.n
            AND lower(btrim(coalesce(v.location, ''))) = c.a);

  RETURN v_result;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.find_listed_pet_pros(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.find_listed_pet_pros(jsonb) TO authenticated, service_role;