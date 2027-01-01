-- Explicit species wording is a ranking signal, not a required keyword. A business
-- that does not mention species stays eligible, while real cat/dog evidence wins ties.
CREATE OR REPLACE FUNCTION public.pet_search_species(_query text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT CASE
    WHEN lower(coalesce(_query,'')) ~ '\m(cats?|kittens?|felines?)\M'
      AND lower(coalesce(_query,'')) !~ '\m(dogs?|pupp(y|ies)|pups?|canines?)\M' THEN 'cat'
    WHEN lower(coalesce(_query,'')) ~ '\m(dogs?|pupp(y|ies)|pups?|canines?)\M'
      AND lower(coalesce(_query,'')) !~ '\m(cats?|kittens?|felines?)\M' THEN 'dog'
    ELSE NULL END
$$;

-- Positive evidence outranks a species-specific competitor; unknown stays neutral.
CREATE OR REPLACE FUNCTION public.pet_species_boost(_species text, _doc text, _has_cat boolean DEFAULT false, _has_dog boolean DEFAULT false)
RETURNS float8 LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT CASE
    WHEN _species = 'cat' THEN CASE
      WHEN coalesce(_has_cat,false) OR lower(coalesce(_doc,'')) ~ '\m(cats?|kittens?|felines?)\M' THEN 0.45
      WHEN coalesce(_has_dog,false) OR lower(coalesce(_doc,'')) ~ '\m(dogs?|pupp(y|ies)|pups?|canines?)\M' THEN -0.18
      ELSE 0 END
    WHEN _species = 'dog' THEN CASE
      WHEN coalesce(_has_dog,false) OR lower(coalesce(_doc,'')) ~ '\m(dogs?|pupp(y|ies)|pups?|canines?)\M' THEN 0.45
      WHEN coalesce(_has_cat,false) OR lower(coalesce(_doc,'')) ~ '\m(cats?|kittens?|felines?)\M' THEN -0.18
      ELSE 0 END
    ELSE 0 END
$$;

-- "Sit" in a training business name is not evidence of pet sitting.
CREATE OR REPLACE FUNCTION public.pet_search_intent_boost(_query text, _category text, _doc text, _site_offer text DEFAULT NULL)
RETURNS float8 LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT CASE
    WHEN lower(coalesce(_query,'')) !~ '\msitt(er|ers|ing)\M' THEN 0
    WHEN lower(coalesce(_category,'')) ~ '(sitting|sitter|daycare)'
      OR lower(coalesce(_doc,'')) ~ '\m(pet|dog|cat|house)[ -]?sitt'
      OR lower(coalesce(_site_offer,'')) ~ '\m(pet|dog|cat|house)[ -]?sitt' THEN 0.30
    WHEN lower(coalesce(_category,'')) ~ 'training' THEN -0.40
    ELSE 0 END
$$;

CREATE OR REPLACE FUNCTION public.search_pet_care_network(p_query text, p_user_lat double precision DEFAULT NULL::double precision, p_user_lng double precision DEFAULT NULL::double precision, p_limit integer DEFAULT 10, p_sort text DEFAULT 'best'::text, p_radius_miles double precision DEFAULT NULL::double precision)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  q text := lower(trim(coalesce(p_query, '')));
  lim int := least(greatest(coalesce(p_limit, 10), 1), 25);
  located bool := p_user_lat IS NOT NULL AND p_user_lng IS NOT NULL;
  srt text := CASE WHEN p_sort = 'price' THEN 'price' WHEN p_sort = 'closest' AND located THEN 'closest' ELSE 'best' END;
  radius float8 := CASE WHEN located AND p_radius_miles > 0 THEN p_radius_miles END;
  roots text[];
  target_species text;
  any_q tsquery; all_q tsquery; label_q tsquery; first_q tsquery;
  -- Extras and small add-ons never stand in for the price of the service itself.
  addon_rx text := '\m(add|added|add[- ]?ons?|additional|extra|2nd|second|only|upgrade|nails?|teeth|glands?|ears?|dremel|facial|medicated|mud|massage|shampoo|paws?|flea|tick|conditioner|polish|bandana|brushing|brush[- ]?out|tooth\w*|oatmeal|hot oil|self[- ]?wash|above|de-?shed\w*|ride|pick ?up)\M';
  uid uuid := auth.uid();
  has_dog bool := false; has_cat bool := false; has_pets bool := false;
  res jsonb;
BEGIN
  IF length(q) < 2 OR length(q) > 100 THEN
    RETURN jsonb_build_object('services','[]'::jsonb,'products','[]'::jsonb,'providers','[]'::jsonb,'places','[]'::jsonb);
  END IF;
  roots := public.pet_search_roots(q);
  IF coalesce(array_length(roots,1),0) = 0 THEN roots := ARRAY[q]; END IF;
  target_species := public.pet_search_species(q);
  any_q := public.pet_site_query(roots, '|', ''); all_q := public.pet_site_query(roots, '&', ''); label_q := public.pet_site_query(roots, '&', 'A'); first_q := public.pet_site_query(roots[1:1], '&', '');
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
      lower(coalesce(mp.business_name,'') || ' ' || coalesce(mp.business_type,'') || ' ' || coalesce(mp.description,'') || ' ' ||
        array_to_string(coalesce(mp.search_keywords,'{}') || coalesce(mp.business_categories,'{}'), ' ')) AS species_doc,
      coalesce(a.weight, 0) AS affinity
    FROM merchants_public mp LEFT JOIN aff a ON a.merchant_id = mp.id
    WHERE mp.approval_status = 'approved' AND coalesce(mp.is_paused,false) = false
  ),
  s_all AS (
    SELECT s.id, s.name, s.description, s.category::text AS category, s.price, s.duration_minutes, s.requires_pet,
      m.id AS merchant_id, m.business_name, m.logo_url, m.address, m.cashback_rate, m.dist, (m.affinity > 0) AS used_before,
      greatest(public.pet_search_score(roots, s.name),
               public.pet_search_score(roots, s.name || ' ' || s.category::text || ' ' || coalesce(s.description,'')) * 0.85) AS base,
      lower(s.name || ' ' || coalesce(s.description,'')) AS sdoc, m.affinity, m.species_doc
    FROM merchant_services s JOIN m ON m.id = s.merchant_id WHERE s.is_active
  ),
  s_scored AS (
    SELECT *, base + species_boost + affinity * 0.3 + coalesce(0.3 / (1 + dist/5), 0)
      - CASE WHEN has_pets AND NOT has_cat AND target_species IS DISTINCT FROM 'cat' AND sdoc ~ '\mcats?\M' AND sdoc !~ '\mdogs?\M' THEN 0.3
             WHEN has_pets AND NOT has_dog AND target_species IS DISTINCT FROM 'dog' AND sdoc ~ '\mdogs?\M' AND sdoc !~ '\mcats?\M' THEN 0.3 ELSE 0 END AS score,
      max(base + species_boost) OVER () AS top
    FROM (
      SELECT s_all.*, public.pet_species_boost(target_species, sdoc || ' ' || species_doc) AS species_boost
      FROM s_all WHERE base >= 0.5 AND (radius IS NULL OR dist <= radius)
    ) z
  ),
  svc AS (
    SELECT id, name, description, category, price, duration_minutes, requires_pet, merchant_id, business_name, logo_url, address, cashback_rate, dist, used_before, score,
      row_number() OVER (ORDER BY CASE WHEN srt='closest' THEN dist END NULLS LAST, CASE WHEN srt='price' THEN price END NULLS LAST, score DESC, dist NULLS LAST, id) AS pos
    FROM s_scored WHERE srt = 'best' OR base + species_boost >= top - 0.25 ORDER BY pos LIMIT lim
  ),
  p_all AS (
    SELECT i.id, i.name, i.description, i.category, i.price, i.image_url, i.merchant_id, (coalesce(i.stock_quantity,1) > 0) AS in_stock, m.business_name, m.address, m.dist,
      greatest(public.pet_search_score(roots, i.name),
               public.pet_search_score(roots, i.name || ' ' || coalesce(i.category,'') || ' ' || coalesce(i.description,'')) * 0.85) AS base,
      coalesce(m.affinity,0) AS affinity, lower(i.name || ' ' || coalesce(i.description,'') || ' ' || coalesce(i.category,'')) AS pdoc, m.species_doc
    FROM pet_store_items i LEFT JOIN m ON m.id = i.merchant_id
    WHERE i.is_active AND (i.merchant_id IS NULL OR m.id IS NOT NULL)
  ),
  p_scored AS (
    SELECT *, base + species_boost + affinity * 0.2 + coalesce(0.3 / (1 + dist/5), 0)
      - CASE WHEN has_pets AND NOT has_cat AND target_species IS DISTINCT FROM 'cat' AND pdoc ~ '\mcats?\M' AND pdoc !~ '\mdogs?\M' THEN 0.3
             WHEN has_pets AND NOT has_dog AND target_species IS DISTINCT FROM 'dog' AND pdoc ~ '\mdogs?\M' AND pdoc !~ '\mcats?\M' THEN 0.3 ELSE 0 END AS score,
      max(base + species_boost) OVER () AS top
    -- PawBucks Store items are delivered, so a distance limit does not apply to them.
    FROM (
      SELECT p_all.*, public.pet_species_boost(target_species, pdoc || ' ' || coalesce(species_doc,'')) AS species_boost
      FROM p_all WHERE base >= 0.5 AND (radius IS NULL OR merchant_id IS NULL OR dist <= radius)
    ) z
  ),
  prod AS (
    SELECT id, name, description, category, price, image_url, merchant_id, in_stock, business_name, address, dist, base,
      row_number() OVER (ORDER BY CASE WHEN srt='closest' THEN dist END NULLS LAST, CASE WHEN srt='price' THEN price END NULLS LAST, score DESC, dist NULLS LAST, id) AS pos
    FROM p_scored WHERE srt = 'best' OR base + species_boost >= top - 0.25 ORDER BY pos LIMIT lim
  ),
  best_svc AS (
    SELECT DISTINCT ON (merchant_id) merchant_id, id AS service_id, name AS matched_service, base,
      min(price) OVER (PARTITION BY merchant_id) AS price_from, sdoc AS service_doc
    FROM s_all WHERE base >= 0.5
    ORDER BY merchant_id, base + public.pet_species_boost(target_species, sdoc || ' ' || species_doc) DESC, base DESC, price NULLS LAST, id
  ),
  -- What a public listing's own website says about this search: the best single line per business.
  -- "whole": one line covers the search. Otherwise the business's name, category and other lines cover the rest,
  -- and the line naming the first search word is shown.
  root_q AS MATERIALIZED (SELECT r, public.pet_site_query(ARRAY[r], '&', '') AS tq FROM unnest(roots) r),
  site_hits AS MATERIALIZED (
    SELECT i.*, i.tsv @@ label_q AS by_label, i.tsv @@ all_q AS whole,
      (i.label || ' ' || coalesce(i.section,'')) ~* '\m(cats?|kittens?|felines?)\M' AS cat_line,
      (i.label || ' ' || coalesce(i.section,'')) ~* '\m(dogs?|pupp(y|ies)|pups?|canines?)\M' AS dog_line,
      (q ~ '\msitt(er|ers|ing)\M' AND (i.label || ' ' || coalesce(i.section,'')) ~* '\m(pet|dog|cat|house)[ -]?sitt') AS sitter_line,
      i.price IS NOT NULL AND ((i.label ~* addon_rx AND q !~* addon_rx)
        -- Under a heading such as "Grooming", only a size, length of stay or package is that service's price.
        OR (NOT i.tsv @@ label_q AND i.label !~* '\m(small|medium|large|x-?large|xs|xl|lbs?|pounds?|breeds?|dogs?|cats?|pupp\w+|kittens?|hours?|hrs?|minutes?|mins?|days?|nights?|nightly|daily|weeks?|sessions?|visits?|classes|package|full|basic|standard|haircuts?|cuts?|per)\M')) AS addon, (length(i.label) > 60 OR i.label LIKE '%?%') AS prose,
      CASE WHEN cardinality(roots) > 1 THEN to_tsvector('simple', coalesce(p.business_name,'') || ' ' || coalesce(p.category,'')) END AS who
    FROM pet_pro_site_items i JOIN public_pet_pros p ON p.id = i.listing_id
    WHERE i.tsv @@ any_q AND NOT p.is_hidden AND p.reuse_confirmed AND p.linked_merchant_id IS NULL AND p.linked_vet_id IS NULL
  ),
  site_covers AS (
    SELECT h.listing_id FROM site_hits h CROSS JOIN root_q r
    WHERE cardinality(roots) > 1 AND (h.tsv @@ r.tq OR h.who @@ r.tq)
    GROUP BY h.listing_id HAVING count(DISTINCT r.r) = cardinality(roots)
  ),
  site AS (
    SELECT DISTINCT ON (x.listing_id) x.listing_id, x.page_url,
      CASE WHEN x.by_label OR x.section IS NULL OR (NOT x.whole AND setweight(strip(to_tsvector('simple', lower(x.label))), 'A') @@ first_q) THEN x.label ELSE rtrim(x.section, ': ') || ': ' || x.label END AS offer,
      CASE WHEN x.whole AND NOT x.addon THEN x.price END AS price,
      CASE WHEN x.whole THEN 0.8 ELSE 0.7 END - CASE WHEN x.prose THEN 0.2 ELSE 0 END AS base
    FROM site_hits x
    WHERE x.whole OR (x.tsv @@ first_q AND x.listing_id IN (SELECT listing_id FROM site_covers))
    ORDER BY x.listing_id,
      CASE WHEN target_species = 'cat' AND x.cat_line THEN 0 WHEN target_species = 'cat' AND x.dog_line THEN 2
           WHEN target_species = 'dog' AND x.dog_line THEN 0 WHEN target_species = 'dog' AND x.cat_line THEN 2 ELSE 1 END,
      x.sitter_line DESC, x.whole DESC, x.prose, (x.price IS NOT NULL AND NOT x.addon) DESC, x.by_label DESC, x.addon, x.price NULLS LAST, length(x.label), x.id
  ),
  -- Species evidence is read only from the private, already-checked website lines.
  -- It is deliberately empty for ordinary searches, so they keep their old cost and order.
  site_species AS MATERIALIZED (
    SELECT i.listing_id,
      bool_or(i.tsv @@ to_tsquery('simple', 'cat | cats | kitten | kittens | feline | felines')) AS has_cat,
      bool_or(i.tsv @@ to_tsquery('simple', 'dog | dogs | puppy | puppies | pup | pups | canine | canines')) AS has_dog
    FROM pet_pro_site_items i
    WHERE target_species IS NOT NULL
      AND i.tsv @@ to_tsquery('simple', 'cat | cats | kitten | kittens | feline | felines | dog | dogs | puppy | puppies | pup | pups | canine | canines')
    GROUP BY i.listing_id
  ),
  v_all AS (
    SELECT 'network' AS source, m.id, m.business_name, m.business_type AS category, m.address, m.logo_url, m.phone,
      m.latitude::float8 AS lat, m.longitude::float8 AS lng, m.dist, b.matched_service, b.service_id, b.price_from, (m.affinity > 0) AS used_before,
      greatest(public.pet_search_score(roots, m.doc), public.pet_search_score(roots, m.doc || ' ' || coalesce(m.description,'')) * 0.85, coalesce(b.base,0) * 0.95) AS base, m.affinity,
      lower(coalesce(b.service_doc,'') || ' ' || m.species_doc) AS species_doc, false AS site_has_cat, false AS site_has_dog,
      m.website_url, NULL::text AS instagram_url, NULL::text AS facebook_url, NULL::text AS tiktok_url, NULL::text AS booking_url,
      NULL::text AS site_offer, NULL::text AS site_url, NULL::timestamptz AS site_checked_at, NULL::boolean AS open_now
    FROM m LEFT JOIN best_svc b ON b.merchant_id = m.id
    UNION ALL
    SELECT 'public', p.id, p.business_name, p.category, p.address, NULL, p.phone, p.latitude::float8, p.longitude::float8,
      public.geo_miles(p_user_lat, p_user_lng, p.latitude::float8, p.longitude::float8),
      NULL::text, NULL::uuid, st.price, false,
      greatest(public.pet_search_score(roots, coalesce(p.business_name,'') || ' ' || coalesce(p.category,'')) * 0.9, coalesce(st.base, 0))::float8, 0::float8,
      lower(coalesce(p.business_name,'') || ' ' || coalesce(p.category,'')) AS species_doc,
      coalesce(ss.has_cat,false) AS site_has_cat, coalesce(ss.has_dog,false) AS site_has_dog,
      p.website_url, p.instagram_url, p.facebook_url, p.tiktok_url, p.booking_url,
      st.offer, st.page_url, ps.checked_at, public.pet_pro_open_now(ps.hours, public.timezone_from_address(p.address))
    FROM public_pet_pros p LEFT JOIN site st ON st.listing_id = p.id LEFT JOIN pet_pro_sites ps ON ps.listing_id = p.id LEFT JOIN site_species ss ON ss.listing_id = p.id
    WHERE NOT p.is_hidden AND p.reuse_confirmed AND p.linked_merchant_id IS NULL AND p.linked_vet_id IS NULL
  ),
  v_scored AS (
    SELECT *, quality + affinity * 0.3 + coalesce(0.3 / (1 + dist/5), 0) AS score, max(quality) OVER () AS top
    FROM (
      SELECT v_all.*,
        base + public.pet_species_boost(target_species, species_doc, site_has_cat, site_has_dog)
          + public.pet_search_intent_boost(q, category, species_doc, site_offer) AS quality
      FROM v_all WHERE base >= 0.45 AND (radius IS NULL OR dist <= radius)
    ) z
  ),
  prov AS (
    SELECT source, id, business_name, category, address, logo_url, phone, lat, lng, dist, matched_service, service_id, price_from, used_before, base,
      website_url, instagram_url, facebook_url, tiktok_url, booking_url, site_offer, site_url, site_checked_at, open_now,
      row_number() OVER (ORDER BY CASE WHEN srt='closest' THEN dist END NULLS LAST, CASE WHEN srt='price' THEN price_from END NULLS LAST, score DESC, dist NULLS LAST, id) AS pos
    FROM v_scored WHERE srt = 'best' OR quality >= top - 0.25 ORDER BY pos LIMIT lim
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


REVOKE ALL ON FUNCTION public.pet_search_species(text), public.pet_species_boost(text,text,boolean,boolean), public.pet_search_intent_boost(text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pet_search_species(text), public.pet_species_boost(text,text,boolean,boolean), public.pet_search_intent_boost(text,text,text,text) TO service_role;
