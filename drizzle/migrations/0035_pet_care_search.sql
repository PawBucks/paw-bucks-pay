CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION public.search_pet_care_network(
  p_query text,
  p_user_lat double precision DEFAULT NULL,
  p_user_lng double precision DEFAULT NULL,
  p_limit int DEFAULT 10
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  q text := lower(trim(coalesce(p_query, '')));
  lim int := least(greatest(coalesce(p_limit, 10), 1), 25);
  pat text;
  res jsonb;
BEGIN
  IF length(q) < 2 OR length(q) > 100 THEN
    RETURN jsonb_build_object('services','[]'::jsonb,'products','[]'::jsonb,'providers','[]'::jsonb,'places','[]'::jsonb);
  END IF;
  pat := '%' || replace(replace(replace(q,'\','\\'),'%','\%'),'_','\_') || '%';

  WITH m AS (
    SELECT mp.*, CASE WHEN p_user_lat IS NULL OR p_user_lng IS NULL OR mp.latitude IS NULL OR mp.longitude IS NULL THEN NULL
      ELSE 3958.8 * 2 * asin(sqrt(power(sin(radians((mp.latitude::float8 - p_user_lat)/2)),2) + cos(radians(p_user_lat))*cos(radians(mp.latitude::float8))*power(sin(radians((mp.longitude::float8 - p_user_lng)/2)),2))) END AS dist
    FROM merchants_public mp
    WHERE mp.approval_status = 'approved' AND coalesce(mp.is_paused,false) = false
  ),
  svc AS (
    SELECT s.id, s.name, s.description, s.category::text AS category, s.price, s.duration_minutes, s.requires_pet,
      m.id AS merchant_id, m.business_name, m.logo_url, m.address, m.cashback_rate, m.dist,
      greatest(word_similarity(q, lower(s.name)), word_similarity(q, lower(coalesce(s.description,''))) * 0.7, word_similarity(q, s.category::text)*0.8) AS score
    FROM merchant_services s JOIN m ON m.id = s.merchant_id
    WHERE s.is_active AND (lower(s.name) LIKE pat OR lower(coalesce(s.description,'')) LIKE pat OR s.category::text LIKE pat OR word_similarity(q, lower(s.name)) > 0.4)
    ORDER BY score DESC, dist NULLS LAST LIMIT lim
  ),
  prod AS (
    SELECT i.id, i.name, i.description, i.category, i.price, i.image_url, i.merchant_id,
      m.business_name, m.address, m.dist,
      greatest(word_similarity(q, lower(i.name)), word_similarity(q, lower(coalesce(i.description,''))) * 0.7, word_similarity(q, lower(coalesce(i.category,'')))*0.8) AS score
    FROM pet_store_items i LEFT JOIN m ON m.id = i.merchant_id
    WHERE i.is_active AND (i.merchant_id IS NULL OR m.id IS NOT NULL)
      AND (lower(i.name) LIKE pat OR lower(coalesce(i.description,'')) LIKE pat OR lower(coalesce(i.category,'')) LIKE pat OR word_similarity(q, lower(i.name)) > 0.4)
    ORDER BY score DESC, dist NULLS LAST LIMIT lim
  ),
  prov AS (
    SELECT * FROM (
      SELECT 'network' AS source, m.id, m.business_name, m.business_type AS category, m.address, m.logo_url, m.phone, m.latitude::float8 AS lat, m.longitude::float8 AS lng, m.dist,
        greatest(word_similarity(q, lower(m.business_name)), word_similarity(q, lower(coalesce(m.business_type,''))), word_similarity(q, lower(coalesce(m.description,'')))*0.7,
          CASE WHEN EXISTS (SELECT 1 FROM unnest(coalesce(m.search_keywords,'{}') || coalesce(m.business_categories,'{}')) k WHERE lower(k) LIKE pat) THEN 0.9 ELSE 0 END) AS score
      FROM m
      WHERE lower(m.business_name) LIKE pat OR lower(coalesce(m.business_type,'')) LIKE pat OR lower(coalesce(m.description,'')) LIKE pat
        OR word_similarity(q, lower(m.business_name)) > 0.4
        OR EXISTS (SELECT 1 FROM unnest(coalesce(m.search_keywords,'{}') || coalesce(m.business_categories,'{}')) k WHERE lower(k) LIKE pat)
      UNION ALL
      SELECT 'public', p.id, p.business_name, p.category, p.address, NULL, p.phone, p.latitude::float8, p.longitude::float8,
        CASE WHEN p_user_lat IS NULL OR p_user_lng IS NULL OR p.latitude IS NULL OR p.longitude IS NULL THEN NULL
          ELSE 3958.8 * 2 * asin(sqrt(power(sin(radians((p.latitude::float8 - p_user_lat)/2)),2) + cos(radians(p_user_lat))*cos(radians(p.latitude::float8))*power(sin(radians((p.longitude::float8 - p_user_lng)/2)),2))) END,
        greatest(word_similarity(q, lower(p.business_name)), word_similarity(q, lower(coalesce(p.category,'')))) * 0.9
      FROM public_pet_pros p
      WHERE NOT p.is_hidden AND p.reuse_confirmed AND p.linked_merchant_id IS NULL AND p.linked_vet_id IS NULL
        AND (lower(p.business_name) LIKE pat OR lower(coalesce(p.category,'')) LIKE pat OR word_similarity(q, lower(p.business_name)) > 0.4)
    ) x ORDER BY score DESC, dist NULLS LAST LIMIT lim
  ),
  plc AS (
    SELECT g.id, g.name, g.area, g.description, g.section, g.tag_label, g.leash_rules, g.official_url,
      greatest(word_similarity(q, lower(g.name)), word_similarity(q, lower(coalesce(g.description,'')))*0.7, word_similarity(q, lower(coalesce(g.section,'')||' '||coalesce(g.tag_label,'')))*0.8) AS score
    FROM guide_places g
    WHERE g.is_active AND (lower(g.name) LIKE pat OR lower(coalesce(g.description,'')) LIKE pat OR lower(coalesce(g.area,'')) LIKE pat
      OR lower(coalesce(g.section,'')) LIKE pat OR lower(coalesce(g.tag_label,'')) LIKE pat OR word_similarity(q, lower(g.name)) > 0.4)
    ORDER BY score DESC LIMIT lim
  )
  SELECT jsonb_build_object(
    'services', coalesce((SELECT jsonb_agg(to_jsonb(svc)) FROM svc), '[]'::jsonb),
    'products', coalesce((SELECT jsonb_agg(to_jsonb(prod)) FROM prod), '[]'::jsonb),
    'providers', coalesce((SELECT jsonb_agg(to_jsonb(prov)) FROM prov), '[]'::jsonb),
    'places', coalesce((SELECT jsonb_agg(to_jsonb(plc)) FROM plc), '[]'::jsonb)
  ) INTO res;
  RETURN res;
END $$;

REVOKE ALL ON FUNCTION public.search_pet_care_network(text, double precision, double precision, int) FROM public;
GRANT EXECUTE ON FUNCTION public.search_pet_care_network(text, double precision, double precision, int) TO anon, authenticated, service_role;