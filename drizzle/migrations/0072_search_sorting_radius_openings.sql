CREATE OR REPLACE FUNCTION public.geo_miles(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
RETURNS double precision LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT CASE WHEN lat1 IS NULL OR lng1 IS NULL OR lat2 IS NULL OR lng2 IS NULL THEN NULL ELSE
    3958.8 * 2 * asin(sqrt(least(1, power(sin(radians((lat2-lat1)/2)),2) + cos(radians(lat1))*cos(radians(lat2))*power(sin(radians((lng2-lng1)/2)),2)))) END
$$;

-- First bookable start for a service in the next 14 days, by the same rules as the booking screen.
CREATE OR REPLACE FUNCTION public.service_next_opening(_service_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  s record; tz text; today date; d date; ov record; has_ov bool; sp_n int; sp_closed bool; slot int; earliest timestamptz;
BEGIN
  SELECT ms.merchant_id, ms.duration_minutes AS dur, coalesce(ms.buffer_minutes,0) AS buf,
    coalesce(nullif(ms.min_notice_hours,0),2) AS notice, m.timezone
    INTO s FROM merchant_services ms JOIN merchants_public m ON m.id = ms.merchant_id
    WHERE ms.id = _service_id AND ms.is_active AND m.approval_status = 'approved' AND NOT coalesce(m.is_paused,false);
  IF NOT FOUND OR coalesce(s.dur,0) <= 0 THEN RETURN NULL; END IF;
  -- These businesses take bookings in another system, so our calendar says nothing about them.
  IF EXISTS (SELECT 1 FROM merchant_booking_integrations i WHERE i.merchant_id = s.merchant_id AND i.is_enabled AND i.replace_in_app_booking) THEN RETURN NULL; END IF;
  tz := coalesce(nullif(s.timezone,''), 'America/New_York');
  BEGIN today := (now() AT TIME ZONE tz)::date;
  EXCEPTION WHEN invalid_parameter_value THEN tz := 'America/New_York'; today := (now() AT TIME ZONE tz)::date; END;
  earliest := now() + make_interval(hours => s.notice);

  FOR d IN SELECT today + n FROM generate_series(0,14) n LOOP
    SELECT count(*), coalesce(bool_or(h.is_closed),false) INTO sp_n, sp_closed FROM business_special_hours h
      WHERE h.merchant_id = s.merchant_id AND (h.special_date = d OR (h.repeat_annually AND to_char(h.special_date,'MM-DD') = to_char(d,'MM-DD')));
    CONTINUE WHEN sp_closed;
    SELECT o.is_available, o.start_time, o.end_time INTO ov FROM merchant_availability_overrides o
      WHERE o.merchant_id = s.merchant_id AND o.override_date = d LIMIT 1;
    has_ov := FOUND;
    CONTINUE WHEN sp_n = 0 AND has_ov AND NOT ov.is_available;

    SELECT min(g) INTO slot FROM (
      SELECT (w->>'start_time')::time AS st, (w->>'end_time')::time AS en, 30 AS step
        FROM business_special_hours h CROSS JOIN LATERAL jsonb_array_elements(h.windows) w
        WHERE sp_n > 0 AND h.merchant_id = s.merchant_id AND (h.special_date = d OR (h.repeat_annually AND to_char(h.special_date,'MM-DD') = to_char(d,'MM-DD')))
      UNION ALL
      SELECT ov.start_time, ov.end_time, 30 WHERE sp_n = 0 AND has_ov AND ov.start_time IS NOT NULL AND ov.end_time IS NOT NULL
      UNION ALL
      SELECT a.start_time, a.end_time, greatest(coalesce(nullif(a.slot_duration_minutes,0),30),5) FROM merchant_availability a
        WHERE sp_n = 0 AND NOT (has_ov AND ov.start_time IS NOT NULL AND ov.end_time IS NOT NULL)
          AND a.merchant_id = s.merchant_id AND a.is_active AND a.day_of_week = extract(dow FROM d)
    ) win
    CROSS JOIN LATERAL generate_series((extract(epoch FROM win.st)/60)::int, (extract(epoch FROM win.en)/60)::int - s.dur, win.step) g
    WHERE ((d + make_interval(mins => g)) AT TIME ZONE tz) >= earliest
      AND NOT EXISTS (SELECT 1 FROM service_bookings b WHERE b.merchant_id = s.merchant_id AND b.booking_date = d AND b.status <> 'cancelled'
        AND g < (extract(epoch FROM b.end_time)/60)::int + s.buf AND g + s.dur > (extract(epoch FROM b.start_time)/60)::int);
    IF slot IS NOT NULL THEN
      RETURN jsonb_build_object('date', to_char(d,'YYYY-MM-DD'), 'time', to_char(make_interval(mins => slot),'HH24:MI'));
    END IF;
  END LOOP;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.service_next_opening(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.service_next_opening(uuid) TO service_role;

DROP FUNCTION public.search_pet_care_network(text, double precision, double precision, integer);
CREATE FUNCTION public.search_pet_care_network(p_query text, p_user_lat double precision DEFAULT NULL, p_user_lng double precision DEFAULT NULL, p_limit integer DEFAULT 10, p_sort text DEFAULT 'best', p_radius_miles double precision DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'extensions' AS $function$
DECLARE
  q text := lower(trim(coalesce(p_query, '')));
  lim int := least(greatest(coalesce(p_limit, 10), 1), 25);
  located bool := p_user_lat IS NOT NULL AND p_user_lng IS NOT NULL;
  srt text := CASE WHEN p_sort = 'price' THEN 'price' WHEN p_sort = 'closest' AND located THEN 'closest' ELSE 'best' END;
  radius float8 := CASE WHEN located AND p_radius_miles > 0 THEN p_radius_miles END;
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

  -- "near" lifts close results in best match. For closest and price order, "top" keeps
  -- only matches about as strong as the best one, so a weak match never wins on distance or price.
  WITH aff AS (SELECT * FROM public.pet_search_affinity(uid)),
  m AS (
    SELECT mp.*, public.geo_miles(p_user_lat, p_user_lng, mp.latitude::float8, mp.longitude::float8) AS dist,
      coalesce(mp.business_name,'') || ' ' || coalesce(mp.business_type,'') || ' ' ||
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
    SELECT *, base + affinity * 0.3 + coalesce(0.3 / (1 + dist/5), 0)
      - CASE WHEN has_pets AND NOT has_cat AND sdoc ~ '\mcats?\M' AND sdoc !~ '\mdogs?\M' THEN 0.3
             WHEN has_pets AND NOT has_dog AND sdoc ~ '\mdogs?\M' AND sdoc !~ '\mcats?\M' THEN 0.3 ELSE 0 END AS score,
      max(base) OVER () AS top
    FROM s_all WHERE base >= 0.5 AND (radius IS NULL OR dist <= radius)
  ),
  svc AS (
    SELECT id, name, description, category, price, duration_minutes, requires_pet, merchant_id, business_name, logo_url, address, cashback_rate, dist, used_before, score,
      row_number() OVER (ORDER BY CASE WHEN srt='closest' THEN dist END NULLS LAST, CASE WHEN srt='price' THEN price END NULLS LAST, score DESC, dist NULLS LAST, id) AS pos
    FROM s_scored WHERE srt = 'best' OR base >= top - 0.25 ORDER BY pos LIMIT lim
  ),
  p_all AS (
    SELECT i.id, i.name, i.description, i.category, i.price, i.image_url, i.merchant_id, (coalesce(i.stock_quantity,1) > 0) AS in_stock, m.business_name, m.address, m.dist,
      greatest(public.pet_search_score(roots, i.name),
               public.pet_search_score(roots, i.name || ' ' || coalesce(i.category,'') || ' ' || coalesce(i.description,'')) * 0.85) AS base,
      coalesce(m.affinity,0) AS affinity, lower(i.name || ' ' || coalesce(i.description,'') || ' ' || coalesce(i.category,'')) AS pdoc
    FROM pet_store_items i LEFT JOIN m ON m.id = i.merchant_id
    WHERE i.is_active AND (i.merchant_id IS NULL OR m.id IS NOT NULL)
  ),
  p_scored AS (
    SELECT *, base + affinity * 0.2 + coalesce(0.3 / (1 + dist/5), 0)
      - CASE WHEN has_pets AND NOT has_cat AND pdoc ~ '\mcats?\M' AND pdoc !~ '\mdogs?\M' THEN 0.3
             WHEN has_pets AND NOT has_dog AND pdoc ~ '\mdogs?\M' AND pdoc !~ '\mcats?\M' THEN 0.3 ELSE 0 END AS score,
      max(base) OVER () AS top
    -- PawBucks Store items are delivered, so a distance limit does not apply to them.
    FROM p_all WHERE base >= 0.5 AND (radius IS NULL OR merchant_id IS NULL OR dist <= radius)
  ),
  prod AS (
    SELECT id, name, description, category, price, image_url, merchant_id, in_stock, business_name, address, dist, base,
      row_number() OVER (ORDER BY CASE WHEN srt='closest' THEN dist END NULLS LAST, CASE WHEN srt='price' THEN price END NULLS LAST, score DESC, dist NULLS LAST, id) AS pos
    FROM p_scored WHERE srt = 'best' OR base >= top - 0.25 ORDER BY pos LIMIT lim
  ),
  best_svc AS (
    SELECT DISTINCT ON (merchant_id) merchant_id, id AS service_id, name AS matched_service, base,
      min(price) OVER (PARTITION BY merchant_id) AS price_from
    FROM s_all WHERE base >= 0.5 ORDER BY merchant_id, base DESC, price NULLS LAST, id
  ),
  v_all AS (
    SELECT 'network' AS source, m.id, m.business_name, m.business_type AS category, m.address, m.logo_url, m.phone,
      m.latitude::float8 AS lat, m.longitude::float8 AS lng, m.dist, b.matched_service, b.service_id, b.price_from, (m.affinity > 0) AS used_before,
      greatest(public.pet_search_score(roots, m.doc), public.pet_search_score(roots, m.doc || ' ' || coalesce(m.description,'')) * 0.85, coalesce(b.base,0) * 0.95) AS base, m.affinity,
      m.website_url, NULL::text AS instagram_url, NULL::text AS facebook_url, NULL::text AS tiktok_url, NULL::text AS booking_url
    FROM m LEFT JOIN best_svc b ON b.merchant_id = m.id
    UNION ALL
    SELECT 'public', p.id, p.business_name, p.category, p.address, NULL, p.phone, p.latitude::float8, p.longitude::float8,
      public.geo_miles(p_user_lat, p_user_lng, p.latitude::float8, p.longitude::float8),
      NULL::text, NULL::uuid, NULL::numeric, false,
      public.pet_search_score(roots, coalesce(p.business_name,'') || ' ' || coalesce(p.category,'')) * 0.9, 0::float8,
      p.website_url, p.instagram_url, p.facebook_url, p.tiktok_url, p.booking_url
    FROM public_pet_pros p
    WHERE NOT p.is_hidden AND p.reuse_confirmed AND p.linked_merchant_id IS NULL AND p.linked_vet_id IS NULL
  ),
  v_scored AS (
    SELECT *, base + affinity * 0.3 + coalesce(0.3 / (1 + dist/5), 0) AS score, max(base) OVER () AS top
    FROM v_all WHERE base >= 0.45 AND (radius IS NULL OR dist <= radius)
  ),
  prov AS (
    SELECT source, id, business_name, category, address, logo_url, phone, lat, lng, dist, matched_service, service_id, price_from, used_before, base,
      website_url, instagram_url, facebook_url, tiktok_url, booking_url,
      row_number() OVER (ORDER BY CASE WHEN srt='closest' THEN dist END NULLS LAST, CASE WHEN srt='price' THEN price_from END NULLS LAST, score DESC, dist NULLS LAST, id) AS pos
    FROM v_scored WHERE srt = 'best' OR base >= top - 0.25 ORDER BY pos LIMIT lim
  ),
  g_all AS (
    SELECT g.id, g.name, g.area, g.description, g.section, g.tag_label, g.leash_rules, g.official_url,
      public.geo_miles(p_user_lat, p_user_lng, g.latitude, g.longitude) AS dist,
      greatest(public.pet_search_score(roots, g.name),
               public.pet_search_score(roots, g.name || ' ' || coalesce(g.section,'') || ' ' || coalesce(g.tag_label,'') || ' ' || coalesce(g.area,'') || ' ' || coalesce(g.description,'')) * 0.85) AS base
    FROM guide_places g WHERE g.is_active
  ),
  g_scored AS (
    SELECT *, base + coalesce(0.3 / (1 + dist/5), 0) AS score, max(base) OVER () AS top
    FROM g_all WHERE base >= 0.5 AND (radius IS NULL OR dist <= radius)
  ),
  plc AS (
    SELECT id, name, area, description, section, tag_label, leash_rules, official_url, dist, score,
      row_number() OVER (ORDER BY CASE WHEN srt='closest' THEN dist END NULLS LAST, score DESC, dist NULLS LAST, id) AS pos
    FROM g_scored WHERE srt = 'best' OR base >= top - 0.25 ORDER BY pos LIMIT lim
  )
  SELECT jsonb_build_object(
    'services', coalesce((SELECT jsonb_agg(to_jsonb(svc) - 'pos' || jsonb_build_object('next_opening', public.service_next_opening(svc.id)) ORDER BY pos) FROM svc), '[]'::jsonb),
    'products', coalesce((SELECT jsonb_agg(to_jsonb(prod) - 'pos' ORDER BY pos) FROM prod), '[]'::jsonb),
    'providers', coalesce((SELECT jsonb_agg(to_jsonb(prov) - 'pos' - 'service_id' || jsonb_build_object('next_opening',
        CASE WHEN prov.service_id IS NOT NULL THEN public.service_next_opening(prov.service_id) END) ORDER BY pos) FROM prov), '[]'::jsonb),
    'places', coalesce((SELECT jsonb_agg(to_jsonb(plc) - 'pos' ORDER BY pos) FROM plc), '[]'::jsonb)
  ) INTO res;
  RETURN res;
END $function$;
REVOKE ALL ON FUNCTION public.search_pet_care_network(text, double precision, double precision, integer, text, double precision) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_pet_care_network(text, double precision, double precision, integer, text, double precision) TO anon, authenticated, service_role;
NOTIFY pgrst, 'reload schema';