ALTER TABLE public.public_pet_pros
  ADD COLUMN instagram_url text,
  ADD COLUMN facebook_url text,
  ADD COLUMN tiktok_url text,
  ADD COLUMN booking_url text,
  ADD COLUMN details_checked_at timestamptz,
  ADD CONSTRAINT public_pet_pros_instagram_url_check CHECK (instagram_url IS NULL OR instagram_url ~ '^https://www\.instagram\.com/[A-Za-z0-9._]+/?$'),
  ADD CONSTRAINT public_pet_pros_facebook_url_check CHECK (facebook_url IS NULL OR facebook_url ~ '^https://www\.facebook\.com/[^[:space:]]+$'),
  ADD CONSTRAINT public_pet_pros_tiktok_url_check CHECK (tiktok_url IS NULL OR tiktok_url ~ '^https://www\.tiktok\.com/@[A-Za-z0-9._]+$'),
  ADD CONSTRAINT public_pet_pros_booking_url_check CHECK (booking_url IS NULL OR booking_url ~ '^https://[^[:space:]]+$');

CREATE OR REPLACE FUNCTION public.search_pet_care_network(p_query text, p_user_lat double precision DEFAULT NULL::double precision, p_user_lng double precision DEFAULT NULL::double precision, p_limit integer DEFAULT 10)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  q text := lower(trim(coalesce(p_query, '')));
  lim int := least(greatest(coalesce(p_limit, 10), 1), 25);
  roots text[];
  uid uuid := auth.uid();
  has_dog bool := false; has_cat bool := false; has_pets bool := false;
  res jsonb;
BEGIN
  IF length(q) < 2 OR length(q) > 100 THEN
    RETURN jsonb_build_object('services','[]'::jsonb,'products','[]'::jsonb,'providers','[]'::jsonb,'places','[]'::jsonb);
  END IF;
  roots := public.pet_search_roots(q);
  IF coalesce(array_length(roots,1),0) = 0 THEN roots := ARRAY[q]; END IF;
  IF uid IS NOT NULL THEN
    SELECT coalesce(bool_or(type::text='dog'),false), coalesce(bool_or(type::text='cat'),false), count(*) > 0
      INTO has_dog, has_cat, has_pets FROM pet_profiles WHERE user_id = uid;
  END IF;

  WITH aff AS (SELECT * FROM public.pet_search_affinity(uid)),
  m AS (
    SELECT mp.*, CASE WHEN p_user_lat IS NULL OR p_user_lng IS NULL OR mp.latitude IS NULL OR mp.longitude IS NULL THEN NULL
      ELSE 3958.8 * 2 * asin(sqrt(power(sin(radians((mp.latitude::float8 - p_user_lat)/2)),2) + cos(radians(p_user_lat))*cos(radians(mp.latitude::float8))*power(sin(radians((mp.longitude::float8 - p_user_lng)/2)),2))) END AS dist,
      coalesce(mp.business_name,'') || ' ' || coalesce(mp.business_type,'') || ' ' || coalesce(mp.description,'') || ' ' ||
        array_to_string(coalesce(mp.search_keywords,'{}') || coalesce(mp.business_categories,'{}'), ' ') AS doc,
      coalesce(a.weight, 0) AS affinity
    FROM merchants_public mp LEFT JOIN aff a ON a.merchant_id = mp.id
    WHERE mp.approval_status = 'approved' AND coalesce(mp.is_paused,false) = false
  ),
  s_all AS (
    SELECT s.id, s.name, s.description, s.category::text AS category, s.price, s.duration_minutes, s.requires_pet,
      m.id AS merchant_id, m.business_name, m.logo_url, m.address, m.cashback_rate, m.dist, (m.affinity > 0) AS used_before,
      greatest(public.pet_search_score(roots, s.name),
               public.pet_search_score(roots, s.name || ' ' || s.category::text || ' ' || coalesce(s.description,'')) * 0.85) AS base,
      lower(s.name || ' ' || coalesce(s.description,'')) AS sdoc, m.affinity
    FROM merchant_services s JOIN m ON m.id = s.merchant_id WHERE s.is_active
  ),
  s_scored AS (
    SELECT *, base + affinity * 0.3
      - CASE WHEN has_pets AND NOT has_cat AND sdoc ~ '\mcats?\M' AND sdoc !~ '\mdogs?\M' THEN 0.3
             WHEN has_pets AND NOT has_dog AND sdoc ~ '\mdogs?\M' AND sdoc !~ '\mcats?\M' THEN 0.3 ELSE 0 END AS score
    FROM s_all WHERE base >= 0.5
  ),
  svc AS (
    SELECT id, name, description, category, price, duration_minutes, requires_pet, merchant_id, business_name, logo_url, address, cashback_rate, dist, used_before, score
    FROM s_scored ORDER BY score DESC, dist NULLS LAST LIMIT lim
  ),
  prod AS (
    SELECT * FROM (
      SELECT i.id, i.name, i.description, i.category, i.price, i.image_url, i.merchant_id, m.business_name, m.address, m.dist,
        greatest(public.pet_search_score(roots, i.name),
                 public.pet_search_score(roots, i.name || ' ' || coalesce(i.category,'') || ' ' || coalesce(i.description,'')) * 0.85) AS base,
        coalesce(m.affinity,0) AS affinity, lower(i.name || ' ' || coalesce(i.description,'') || ' ' || coalesce(i.category,'')) AS pdoc
      FROM pet_store_items i LEFT JOIN m ON m.id = i.merchant_id
      WHERE i.is_active AND (i.merchant_id IS NULL OR m.id IS NOT NULL)
    ) z WHERE base >= 0.5
    ORDER BY base + affinity * 0.2
      - CASE WHEN has_pets AND NOT has_cat AND pdoc ~ '\mcats?\M' AND pdoc !~ '\mdogs?\M' THEN 0.3
             WHEN has_pets AND NOT has_dog AND pdoc ~ '\mdogs?\M' AND pdoc !~ '\mcats?\M' THEN 0.3 ELSE 0 END DESC, dist NULLS LAST
    LIMIT lim
  ),
  best_svc AS (
    SELECT DISTINCT ON (merchant_id) merchant_id, name AS matched_service, base FROM s_all WHERE base >= 0.5 ORDER BY merchant_id, base DESC
  ),
  prov AS (
    SELECT * FROM (
      SELECT 'network' AS source, m.id, m.business_name, m.business_type AS category, m.address, m.logo_url, m.phone,
        m.latitude::float8 AS lat, m.longitude::float8 AS lng, m.dist, b.matched_service, (m.affinity > 0) AS used_before,
        greatest(public.pet_search_score(roots, m.doc), coalesce(b.base,0) * 0.95) AS base, m.affinity,
        m.website_url, NULL::text AS instagram_url, NULL::text AS facebook_url, NULL::text AS tiktok_url, NULL::text AS booking_url
      FROM m LEFT JOIN best_svc b ON b.merchant_id = m.id
      UNION ALL
      SELECT 'public', p.id, p.business_name, p.category, p.address, NULL, p.phone, p.latitude::float8, p.longitude::float8,
        CASE WHEN p_user_lat IS NULL OR p_user_lng IS NULL OR p.latitude IS NULL OR p.longitude IS NULL THEN NULL
          ELSE 3958.8 * 2 * asin(sqrt(power(sin(radians((p.latitude::float8 - p_user_lat)/2)),2) + cos(radians(p_user_lat))*cos(radians(p.latitude::float8))*power(sin(radians((p.longitude::float8 - p_user_lng)/2)),2))) END,
        NULL::text, false,
        public.pet_search_score(roots, coalesce(p.business_name,'') || ' ' || coalesce(p.category,'')) * 0.9, 0::float8,
        p.website_url, p.instagram_url, p.facebook_url, p.tiktok_url, p.booking_url
      FROM public_pet_pros p
      WHERE NOT p.is_hidden AND p.reuse_confirmed AND p.linked_merchant_id IS NULL AND p.linked_vet_id IS NULL
    ) x WHERE base >= 0.45 ORDER BY base + affinity * 0.3 DESC, dist NULLS LAST LIMIT lim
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
    'products', coalesce((SELECT jsonb_agg(to_jsonb(prod) - 'pdoc' - 'affinity') FROM prod), '[]'::jsonb),
    'providers', coalesce((SELECT jsonb_agg(to_jsonb(prov) - 'affinity') FROM prov), '[]'::jsonb),
    'places', coalesce((SELECT jsonb_agg(to_jsonb(plc)) FROM plc), '[]'::jsonb)
  ) INTO res;
  RETURN res;
END $function$
;
