CREATE TABLE public.pet_search_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  query text NOT NULL CHECK (length(query) BETWEEN 2 AND 100),
  result_count int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pet_search_history_user_idx ON public.pet_search_history(user_id, created_at DESC);
ALTER TABLE public.pet_search_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own search history readable" ON public.pet_search_history FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "Own search history deletable" ON public.pet_search_history FOR DELETE TO authenticated USING (user_id = auth.uid());
GRANT SELECT, DELETE ON public.pet_search_history TO authenticated;

CREATE OR REPLACE FUNCTION public.log_pet_care_search(p_query text, p_result_count int)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q text := trim(coalesce(p_query,''));
BEGIN
  IF auth.uid() IS NULL OR length(q) < 2 OR length(q) > 100 THEN RETURN; END IF;
  -- skip if same query logged in last 10 minutes
  IF EXISTS (SELECT 1 FROM pet_search_history WHERE user_id = auth.uid() AND lower(query) = lower(q) AND created_at > now() - interval '10 minutes') THEN RETURN; END IF;
  INSERT INTO pet_search_history(user_id, query, result_count) VALUES (auth.uid(), q, greatest(coalesce(p_result_count,0),0));
  DELETE FROM pet_search_history WHERE user_id = auth.uid() AND id NOT IN (SELECT id FROM pet_search_history WHERE user_id = auth.uid() ORDER BY created_at DESC LIMIT 200);
END $$;
REVOKE ALL ON FUNCTION public.log_pet_care_search(text,int) FROM public;
GRANT EXECUTE ON FUNCTION public.log_pet_care_search(text,int) TO authenticated;

-- Personal affinity: merchants this user has booked or interacted with
CREATE OR REPLACE FUNCTION public.pet_search_affinity(p_uid uuid)
RETURNS TABLE(merchant_id uuid, weight float8) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT merchant_id, least(sum(w), 1.0)::float8 FROM (
    SELECT b.merchant_id, CASE WHEN b.status = 'completed' THEN 0.6 ELSE 0.4 END::float8 w
      FROM service_bookings b WHERE p_uid IS NOT NULL AND b.user_id = p_uid AND b.merchant_id IS NOT NULL
    UNION ALL
    SELECT e.merchant_id, 0.15 FROM care_action_events e
      WHERE p_uid IS NOT NULL AND e.user_id = p_uid AND e.merchant_id IS NOT NULL AND e.created_at > now() - interval '180 days'
  ) x GROUP BY merchant_id
$$;
REVOKE ALL ON FUNCTION public.pet_search_affinity(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pet_search_affinity(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.search_pet_care_network(
  p_query text, p_user_lat double precision DEFAULT NULL, p_user_lng double precision DEFAULT NULL, p_limit int DEFAULT 10
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, extensions AS $$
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
        greatest(public.pet_search_score(roots, m.doc), coalesce(b.base,0) * 0.95) AS base, m.affinity
      FROM m LEFT JOIN best_svc b ON b.merchant_id = m.id
      UNION ALL
      SELECT 'public', p.id, p.business_name, p.category, p.address, NULL, p.phone, p.latitude::float8, p.longitude::float8,
        CASE WHEN p_user_lat IS NULL OR p_user_lng IS NULL OR p.latitude IS NULL OR p.longitude IS NULL THEN NULL
          ELSE 3958.8 * 2 * asin(sqrt(power(sin(radians((p.latitude::float8 - p_user_lat)/2)),2) + cos(radians(p_user_lat))*cos(radians(p.latitude::float8))*power(sin(radians((p.longitude::float8 - p_user_lng)/2)),2))) END,
        NULL::text, false,
        public.pet_search_score(roots, coalesce(p.business_name,'') || ' ' || coalesce(p.category,'')) * 0.9, 0::float8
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
END $$;
REVOKE ALL ON FUNCTION public.search_pet_care_network(text, double precision, double precision, int) FROM public;
GRANT EXECUTE ON FUNCTION public.search_pet_care_network(text, double precision, double precision, int) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_pet_care_suggestions()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); out jsonb := '[]'::jsonb;
BEGIN
  IF uid IS NOT NULL THEN
    out := out || coalesce((SELECT jsonb_agg(jsonb_build_object('kind','recent','label',query,'query',query)) FROM (
      SELECT DISTINCT ON (lower(query)) query, created_at FROM pet_search_history
      WHERE user_id = uid AND result_count > 0 ORDER BY lower(query), created_at DESC) r
      WHERE true ORDER BY 1 LIMIT 0), '[]'::jsonb);
    out := out || coalesce((SELECT jsonb_agg(x) FROM (
      SELECT jsonb_build_object('kind','recent','label',query,'query',query) x FROM (
        SELECT DISTINCT ON (lower(query)) query, created_at FROM pet_search_history
        WHERE user_id = uid AND result_count > 0 ORDER BY lower(query), created_at DESC) r
      ORDER BY created_at DESC LIMIT 4) y), '[]'::jsonb);
    out := out || coalesce((SELECT jsonb_agg(x) FROM (
      SELECT jsonb_build_object('kind','book_again','label','Book again: ' || mp.business_name,'merchant_id', mp.id) x
      FROM (SELECT merchant_id, max(created_at) last FROM service_bookings WHERE user_id = uid AND status IN ('completed','confirmed') GROUP BY merchant_id) b
      JOIN merchants_public mp ON mp.id = b.merchant_id
      WHERE mp.approval_status = 'approved' AND coalesce(mp.is_paused,false) = false
      ORDER BY b.last DESC LIMIT 3) y), '[]'::jsonb);
  END IF;
  out := out || coalesce((SELECT jsonb_agg(x) FROM (
    SELECT jsonb_build_object('kind','service','label', initcap(replace(s.category::text,'_',' ')),'query', replace(s.category::text,'_',' ')) x
    FROM merchant_services s JOIN merchants_public mp ON mp.id = s.merchant_id
    WHERE s.is_active AND mp.approval_status='approved' AND coalesce(mp.is_paused,false)=false AND s.category::text <> 'other'
    GROUP BY s.category ORDER BY count(*) DESC LIMIT 5) y), '[]'::jsonb);
  out := out || coalesce((SELECT jsonb_agg(x) FROM (
    SELECT jsonb_build_object('kind','event','label', name,'query', name) x FROM guide_events WHERE is_active ORDER BY sort_order NULLS LAST LIMIT 2) y), '[]'::jsonb);
  RETURN out;
END $$;
REVOKE ALL ON FUNCTION public.get_pet_care_suggestions() FROM public;
GRANT EXECUTE ON FUNCTION public.get_pet_care_suggestions() TO anon, authenticated, service_role;