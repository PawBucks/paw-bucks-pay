CREATE OR REPLACE FUNCTION public.pet_search_roots(p_query text)
RETURNS text[] LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE
  toks text[];
  t text;
  r text;
  out text[] := '{}';
  stop text[] := ARRAY['dog','dogs','pet','pets','puppy','my','for','a','an','the','near','me','in','and','of','to','with','best','local','service','services','cat','cats'];
  keep_species text[] := '{}';
BEGIN
  toks := regexp_split_to_array(lower(regexp_replace(coalesce(p_query,''), '[^a-zA-Z0-9 ]', ' ', 'g')), '\s+');
  FOREACH t IN ARRAY toks LOOP
    CONTINUE WHEN t IS NULL OR length(t) < 2;
    IF t = ANY(stop) THEN keep_species := keep_species || t; CONTINUE; END IF;
    r := t;
    IF length(r) > 5 AND r LIKE '%ing' THEN r := left(r, length(r)-3);
    ELSIF length(r) > 5 AND r LIKE '%ers' THEN r := left(r, length(r)-3);
    ELSIF length(r) > 4 AND r LIKE '%er' THEN r := left(r, length(r)-2);
    ELSIF length(r) > 4 AND r LIKE '%es' THEN r := left(r, length(r)-2);
    ELSIF length(r) > 3 AND r LIKE '%s' AND r NOT LIKE '%ss' THEN r := left(r, length(r)-1);
    END IF;
    IF length(r) > 3 AND r LIKE '%e' THEN r := left(r, length(r)-1); END IF;
    -- doubled consonant (sitting -> sitt -> sit)
    IF length(r) > 3 AND right(r,1) = substr(r, length(r)-1, 1) AND right(r,1) !~ '[aeiou]' THEN r := left(r, length(r)-1); END IF;
    r := CASE r
      WHEN 'veterinarian' THEN 'vet' WHEN 'veterinary' THEN 'vet' WHEN 'kennel' THEN 'board'
      WHEN 'kibbl' THEN 'food' WHEN 'treat' THEN 'treat' WHEN 'bath' THEN 'groom'
      ELSE r END;
    IF length(r) >= 3 AND NOT r = ANY(out) THEN out := out || r; END IF;
  END LOOP;
  IF array_length(out,1) IS NULL THEN
    -- query was only filler words like "dog": search for them directly
    SELECT coalesce(array_agg(DISTINCT rtrim(x,'s')), '{}') INTO out FROM unnest(keep_species) x WHERE length(x) >= 3;
  END IF;
  RETURN out;
END $$;

CREATE OR REPLACE FUNCTION public.pet_search_score(p_roots text[], p_doc text)
RETURNS float8 LANGUAGE sql IMMUTABLE SET search_path = public, extensions AS $$
  SELECT CASE WHEN coalesce(array_length(p_roots,1),0) = 0 OR p_doc IS NULL THEN 0::float8 ELSE
    (SELECT sum(CASE WHEN position(r IN lower(p_doc)) > 0 THEN 1.0
                     WHEN length(r) >= 4 AND extensions.word_similarity(r, lower(p_doc)) >= 0.6 THEN 0.6
                     ELSE 0 END) FROM unnest(p_roots) r)::float8 / array_length(p_roots,1) END
$$;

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
  roots text[];
  res jsonb;
BEGIN
  IF length(q) < 2 OR length(q) > 100 THEN
    RETURN jsonb_build_object('services','[]'::jsonb,'products','[]'::jsonb,'providers','[]'::jsonb,'places','[]'::jsonb);
  END IF;
  roots := public.pet_search_roots(q);
  IF coalesce(array_length(roots,1),0) = 0 THEN roots := ARRAY[q]; END IF;

  WITH m AS (
    SELECT mp.*, CASE WHEN p_user_lat IS NULL OR p_user_lng IS NULL OR mp.latitude IS NULL OR mp.longitude IS NULL THEN NULL
      ELSE 3958.8 * 2 * asin(sqrt(power(sin(radians((mp.latitude::float8 - p_user_lat)/2)),2) + cos(radians(p_user_lat))*cos(radians(mp.latitude::float8))*power(sin(radians((mp.longitude::float8 - p_user_lng)/2)),2))) END AS dist,
      coalesce(mp.business_name,'') || ' ' || coalesce(mp.business_type,'') || ' ' || coalesce(mp.description,'') || ' ' ||
        array_to_string(coalesce(mp.search_keywords,'{}') || coalesce(mp.business_categories,'{}'), ' ') AS doc
    FROM merchants_public mp
    WHERE mp.approval_status = 'approved' AND coalesce(mp.is_paused,false) = false
  ),
  s_all AS (
    SELECT s.id, s.name, s.description, s.category::text AS category, s.price, s.duration_minutes, s.requires_pet,
      m.id AS merchant_id, m.business_name, m.logo_url, m.address, m.cashback_rate, m.dist,
      greatest(public.pet_search_score(roots, s.name) * 1.0,
               public.pet_search_score(roots, s.name || ' ' || s.category::text || ' ' || coalesce(s.description,'')) * 0.85) AS score
    FROM merchant_services s JOIN m ON m.id = s.merchant_id
    WHERE s.is_active
  ),
  svc AS (
    SELECT * FROM s_all WHERE score >= 0.5 ORDER BY score DESC, dist NULLS LAST LIMIT lim
  ),
  prod AS (
    SELECT * FROM (
      SELECT i.id, i.name, i.description, i.category, i.price, i.image_url, i.merchant_id,
        m.business_name, m.address, m.dist,
        greatest(public.pet_search_score(roots, i.name),
                 public.pet_search_score(roots, i.name || ' ' || coalesce(i.category,'') || ' ' || coalesce(i.description,'')) * 0.85) AS score
      FROM pet_store_items i LEFT JOIN m ON m.id = i.merchant_id
      WHERE i.is_active AND (i.merchant_id IS NULL OR m.id IS NOT NULL)
    ) z WHERE score >= 0.5 ORDER BY score DESC, dist NULLS LAST LIMIT lim
  ),
  best_svc AS (
    SELECT DISTINCT ON (merchant_id) merchant_id, name AS matched_service, score
    FROM s_all WHERE score >= 0.5 ORDER BY merchant_id, score DESC
  ),
  prov AS (
    SELECT * FROM (
      SELECT 'network' AS source, m.id, m.business_name, m.business_type AS category, m.address, m.logo_url, m.phone,
        m.latitude::float8 AS lat, m.longitude::float8 AS lng, m.dist, b.matched_service,
        greatest(public.pet_search_score(roots, m.doc), coalesce(b.score,0) * 0.95) AS score
      FROM m LEFT JOIN best_svc b ON b.merchant_id = m.id
      UNION ALL
      SELECT 'public', p.id, p.business_name, p.category, p.address, NULL, p.phone, p.latitude::float8, p.longitude::float8,
        CASE WHEN p_user_lat IS NULL OR p_user_lng IS NULL OR p.latitude IS NULL OR p.longitude IS NULL THEN NULL
          ELSE 3958.8 * 2 * asin(sqrt(power(sin(radians((p.latitude::float8 - p_user_lat)/2)),2) + cos(radians(p_user_lat))*cos(radians(p.latitude::float8))*power(sin(radians((p.longitude::float8 - p_user_lng)/2)),2))) END,
        NULL::text,
        public.pet_search_score(roots, coalesce(p.business_name,'') || ' ' || coalesce(p.category,'')) * 0.9
      FROM public_pet_pros p
      WHERE NOT p.is_hidden AND p.reuse_confirmed AND p.linked_merchant_id IS NULL AND p.linked_vet_id IS NULL
    ) x WHERE score >= 0.45 ORDER BY score DESC, dist NULLS LAST LIMIT lim
  ),
  plc AS (
    SELECT * FROM (
      SELECT g.id, g.name, g.area, g.description, g.section, g.tag_label, g.leash_rules, g.official_url,
        greatest(public.pet_search_score(roots, g.name),
                 public.pet_search_score(roots, g.name || ' ' || coalesce(g.section,'') || ' ' || coalesce(g.tag_label,'') || ' ' || coalesce(g.area,'') || ' ' || coalesce(g.description,'')) * 0.85) AS score
      FROM guide_places g WHERE g.is_active
    ) z WHERE score >= 0.5 ORDER BY score DESC LIMIT lim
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
GRANT EXECUTE ON FUNCTION public.pet_search_roots(text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.pet_search_score(text[], text) TO anon, authenticated, service_role;