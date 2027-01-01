-- What each public listing's own website says: short lines with prices, opening hours and when it was last read.
-- Server-only: the app reads it through search_pet_care_network and get_pet_pro_site_details.
CREATE TABLE public.pet_pro_sites (
  listing_id uuid PRIMARY KEY REFERENCES public.public_pet_pros(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'reading' CHECK (status IN ('reading','read','empty','blocked','failed','not_a_site')),
  hours jsonb,
  pages int NOT NULL DEFAULT 0,
  failures int NOT NULL DEFAULT 0,
  checked_at timestamptz,
  rendered_at timestamptz,
  next_check_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.pet_pro_sites TO service_role;
REVOKE ALL ON public.pet_pro_sites FROM anon, authenticated;
ALTER TABLE public.pet_pro_sites ENABLE ROW LEVEL SECURITY;
CREATE INDEX pet_pro_sites_next_check_idx ON public.pet_pro_sites(next_check_at);

CREATE TABLE public.pet_pro_site_items (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  listing_id uuid NOT NULL REFERENCES public.public_pet_pros(id) ON DELETE CASCADE,
  label text NOT NULL,
  section text,
  price numeric,
  page_url text NOT NULL,
  -- "Walk-ins" and "board certified" are not walking or boarding.
  tsv tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('simple'::regconfig, regexp_replace(lower(label), 'walk[- ]?ins?\M|board[- ]certif\w*', ' ', 'g')), 'A') ||
    setweight(to_tsvector('simple'::regconfig, regexp_replace(lower(coalesce(section,'')), 'walk[- ]?ins?\M|board[- ]certif\w*', ' ', 'g')), 'B')
  ) STORED
);
GRANT ALL ON public.pet_pro_site_items TO service_role;
REVOKE ALL ON public.pet_pro_site_items FROM anon, authenticated;
ALTER TABLE public.pet_pro_site_items ENABLE ROW LEVEL SECURITY;
CREATE INDEX pet_pro_site_items_listing_idx ON public.pet_pro_site_items(listing_id);
CREATE INDEX pet_pro_site_items_tsv_idx ON public.pet_pro_site_items USING gin(tsv);

-- Search words as pet_search_roots shortens them ("hik", "groom"), matched at the start of a word.
-- Short or ambiguous ones list their real forms, so "treat" does not find "treatment".
CREATE OR REPLACE FUNCTION public.pet_site_query(_roots text[], _op text, _weight text)
RETURNS tsquery LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT to_tsquery('simple', string_agg('(' || (
    SELECT string_agg(w || CASE WHEN w LIKE '%*' THEN '' ELSE ':' END || _weight, '|') FROM unnest(CASE r
      WHEN 'treat' THEN ARRAY['treat','treats'] WHEN 'vet' THEN ARRAY['vet','vets','veterinary','veterinarian','veterinarians']
      WHEN 'board' THEN ARRAY['board','boarding','boarded'] WHEN 'walk' THEN ARRAY['walk','walks','walking','walker','walkers']
      WHEN 'train' THEN ARRAY['train','training','trainer','trainers'] WHEN 'sit' THEN ARRAY['sit','sits','sitting','sitter','sitters','petsitting']
      WHEN 'groom' THEN ARRAY['groom:*','bath','baths','bathing'] WHEN 'hik' THEN ARRAY['hike','hikes','hiking','hiker','hikers']
      ELSE CASE WHEN length(r) <= 3 THEN ARRAY[r, r||'s', r||'e', r||'es', r||'ing', r||right(r,1)||'ing'] ELSE ARRAY[r||':*'] END END) w
  ) || ')', ' ' || CASE WHEN _op = '&' THEN '&' ELSE '|' END || ' ')) FROM unnest(_roots) r WHERE r ~ '^[a-z0-9]+$'
$$;

CREATE OR REPLACE FUNCTION public.pet_pro_open_now(_hours jsonb, _tz text)
RETURNS boolean LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  SELECT CASE WHEN _hours IS NULL OR jsonb_typeof(_hours) <> 'array' OR _tz IS NULL THEN NULL ELSE (
    SELECT coalesce(bool_or(CASE WHEN h->>'c' > h->>'o' THEN (h->>'d')::int = n.d AND n.t >= h->>'o' AND n.t < h->>'c'
      -- Closes after midnight.
      ELSE ((h->>'d')::int = n.d AND n.t >= h->>'o') OR (((h->>'d')::int + 1) % 7 = n.d AND n.t < h->>'c') END), false)
    FROM jsonb_array_elements(_hours) h, (SELECT extract(dow FROM now() AT TIME ZONE _tz)::int AS d, to_char(now() AT TIME ZONE _tz, 'HH24:MI') AS t) n) END
$$;

-- Hands out the next websites to read, never the same one twice at once.
CREATE OR REPLACE FUNCTION public.claim_pet_pro_sites(_limit int)
RETURNS TABLE(listing_id uuid, website_url text, address text, needs_booking boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
#variable_conflict use_column
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('claim_pet_pro_sites', 0));
  RETURN QUERY
  WITH due AS (
    SELECT p.id FROM public_pet_pros p LEFT JOIN pet_pro_sites s ON s.listing_id = p.id
    WHERE p.website_url IS NOT NULL AND NOT p.is_hidden AND p.reuse_confirmed AND p.linked_merchant_id IS NULL AND p.linked_vet_id IS NULL
      AND (s.listing_id IS NULL OR s.next_check_at <= now())
    ORDER BY s.checked_at NULLS FIRST, p.id LIMIT least(greatest(_limit, 1), 10)
  ), leased AS (
    INSERT INTO pet_pro_sites(listing_id, next_check_at) SELECT id, now() + interval '1 hour' FROM due
    ON CONFLICT (listing_id) DO UPDATE SET next_check_at = excluded.next_check_at RETURNING pet_pro_sites.listing_id
  )
  SELECT p.id, p.website_url, p.address, p.booking_url IS NULL FROM public_pet_pros p JOIN leased l ON l.listing_id = p.id;
END $$;

-- Saves one website in one step. A failed re-read keeps what was read before, for up to three tries.
CREATE OR REPLACE FUNCTION public.save_pet_pro_site(_listing_id uuid, _website_url text, _status text, _pages int, _rendered boolean, _hours jsonb, _items jsonb, _booking_url text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE ok boolean := _status = 'read'; tries int;
BEGIN
  -- The website was changed while it was being read: the new one is read next time.
  IF NOT EXISTS (SELECT 1 FROM public_pet_pros WHERE id = _listing_id AND website_url = _website_url) THEN RETURN; END IF;
  UPDATE pet_pro_sites SET status = _status, pages = _pages, failures = CASE WHEN ok THEN 0 ELSE failures + 1 END,
    hours = CASE WHEN ok THEN _hours ELSE hours END, checked_at = CASE WHEN ok THEN now() ELSE checked_at END,
    rendered_at = CASE WHEN _rendered THEN now() ELSE rendered_at END,
    next_check_at = now() + CASE WHEN _status = 'failed' AND failures < 2 THEN interval '3 days' ELSE interval '30 days' END
    WHERE listing_id = _listing_id RETURNING failures INTO tries;
  IF tries IS NULL THEN RETURN; END IF;
  IF ok OR tries >= 3 OR _status IN ('blocked','not_a_site') THEN DELETE FROM pet_pro_site_items WHERE listing_id = _listing_id; END IF;
  IF NOT ok THEN
    IF tries >= 3 OR _status IN ('blocked','not_a_site') THEN UPDATE pet_pro_sites SET hours = NULL, checked_at = NULL WHERE listing_id = _listing_id; END IF;
    RETURN;
  END IF;
  INSERT INTO pet_pro_site_items(listing_id, label, section, price, page_url)
    SELECT _listing_id, left(x.label,200), left(x.section,80), x.price, left(x.page_url,600)
    FROM jsonb_to_recordset(_items) x(label text, section text, price numeric, page_url text) WHERE length(x.label) >= 3 AND x.page_url ~ '^https?://' LIMIT 220;
  IF _booking_url ~ '^https://' THEN UPDATE public_pet_pros SET booking_url = _booking_url, updated_at = now() WHERE id = _listing_id AND booking_url IS NULL; END IF;
END $$;

-- A new website address starts over; what the old site said no longer applies.
CREATE OR REPLACE FUNCTION public.reset_pet_pro_site() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  DELETE FROM pet_pro_site_items WHERE listing_id = NEW.id; DELETE FROM pet_pro_sites WHERE listing_id = NEW.id; RETURN NEW;
END $$;
CREATE TRIGGER reset_pet_pro_site AFTER UPDATE OF website_url ON public.public_pet_pros FOR EACH ROW WHEN (OLD.website_url IS DISTINCT FROM NEW.website_url) EXECUTE FUNCTION public.reset_pet_pro_site();

-- The listing page: prices and hours, only for a listing the public can see.
CREATE OR REPLACE FUNCTION public.get_pet_pro_site_details(_listing_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object('checked_at', s.checked_at, 'hours', s.hours, 'open_now', public.pet_pro_open_now(s.hours, public.timezone_from_address(p.address)),
    'prices', coalesce((SELECT jsonb_agg(jsonb_build_object('label', CASE WHEN i.section IS NULL THEN i.label ELSE i.section || ': ' || i.label END, 'price', i.price, 'page_url', i.page_url) ORDER BY i.id)
      FROM (SELECT * FROM pet_pro_site_items WHERE listing_id = p.id AND price IS NOT NULL ORDER BY id LIMIT 12) i), '[]'::jsonb))
  FROM pet_pro_sites s JOIN public_pet_pros p ON p.id = s.listing_id
  WHERE p.id = _listing_id AND s.checked_at IS NOT NULL AND NOT p.is_hidden AND p.reuse_confirmed AND p.linked_merchant_id IS NULL AND p.linked_vet_id IS NULL
$$;

CREATE OR REPLACE FUNCTION public.pet_pro_site_progress()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT (has_role(auth.uid(),'admin') OR has_role(auth.uid(),'superadmin')) OR NOT admin_session_verified() THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT jsonb_build_object('total', count(*), 'read', count(*) FILTER (WHERE s.checked_at IS NOT NULL), 'with_prices', count(*) FILTER (WHERE EXISTS (SELECT 1 FROM pet_pro_site_items i WHERE i.listing_id = p.id AND i.price IS NOT NULL)),
    'with_hours', count(*) FILTER (WHERE s.hours IS NOT NULL), 'waiting', count(*) FILTER (WHERE s.listing_id IS NULL OR s.status = 'reading'), 'unreadable', count(*) FILTER (WHERE s.checked_at IS NULL AND s.status NOT IN ('reading')), 'last_read', max(s.checked_at))
    FROM public_pet_pros p LEFT JOIN pet_pro_sites s ON s.listing_id = p.id
    WHERE p.website_url IS NOT NULL AND NOT p.is_hidden AND p.reuse_confirmed AND p.linked_merchant_id IS NULL AND p.linked_vet_id IS NULL);
END $$;

REVOKE ALL ON FUNCTION public.claim_pet_pro_sites(int), public.save_pet_pro_site(uuid,text,text,int,boolean,jsonb,jsonb,text), public.reset_pet_pro_site(), public.pet_pro_open_now(jsonb,text), public.pet_site_query(text[],text,text), public.pet_pro_site_progress(), public.get_pet_pro_site_details(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_pet_pro_sites(int), public.save_pet_pro_site(uuid,text,text,int,boolean,jsonb,jsonb,text), public.pet_pro_open_now(jsonb,text), public.pet_site_query(text[],text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.pet_pro_site_progress() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_pet_pro_site_details(uuid) TO anon, authenticated, service_role;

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
  any_q tsquery; all_q tsquery; label_q tsquery;
  uid uuid := auth.uid();
  has_dog bool := false; has_cat bool := false; has_pets bool := false;
  res jsonb;
BEGIN
  IF length(q) < 2 OR length(q) > 100 THEN
    RETURN jsonb_build_object('services','[]'::jsonb,'products','[]'::jsonb,'providers','[]'::jsonb,'places','[]'::jsonb);
  END IF;
  roots := public.pet_search_roots(q);
  IF coalesce(array_length(roots,1),0) = 0 THEN roots := ARRAY[q]; END IF;
  any_q := public.pet_site_query(roots, '|', ''); all_q := public.pet_site_query(roots, '&', ''); label_q := public.pet_site_query(roots, '&', 'A');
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
  -- What a public listing's own website says about this search: the best single line per business.
  -- A line covers the search by itself, or together with the business's name and category.
  site AS (
    SELECT DISTINCT ON (x.listing_id) x.listing_id, x.page_url, x.by_label,
      CASE WHEN x.by_label OR x.section IS NULL THEN x.label ELSE x.section || ': ' || x.label END AS offer,
      CASE WHEN x.by_label OR (x.whole AND NOT x.addon) THEN x.price END AS price,
      CASE WHEN x.whole THEN 0.8 ELSE 0.7 END - CASE WHEN length(x.label) > 60 THEN 0.2 ELSE 0 END AS base
    FROM (
      SELECT i.*, i.tsv @@ label_q AS by_label, i.tsv @@ all_q AS whole,
        i.label ~* '\m(add[- ]?ons?|additional|extra|only|upgrade|nails?|teeth|glands?|ears?|dremel)\M' AS addon
      FROM pet_pro_site_items i JOIN public_pet_pros p ON p.id = i.listing_id
      WHERE i.tsv @@ any_q AND NOT p.is_hidden AND p.reuse_confirmed AND p.linked_merchant_id IS NULL AND p.linked_vet_id IS NULL
        AND (i.tsv @@ all_q OR (i.tsv || to_tsvector('simple', coalesce(p.business_name,'') || ' ' || coalesce(p.category,''))) @@ all_q)
    ) x
    ORDER BY x.listing_id, x.whole DESC, (length(x.label) > 60), (x.price IS NOT NULL AND (x.by_label OR NOT x.addon)) DESC, x.by_label DESC, x.addon, x.price NULLS LAST, length(x.label), x.id
  ),
  v_all AS (
    SELECT 'network' AS source, m.id, m.business_name, m.business_type AS category, m.address, m.logo_url, m.phone,
      m.latitude::float8 AS lat, m.longitude::float8 AS lng, m.dist, b.matched_service, b.service_id, b.price_from, (m.affinity > 0) AS used_before,
      greatest(public.pet_search_score(roots, m.doc), public.pet_search_score(roots, m.doc || ' ' || coalesce(m.description,'')) * 0.85, coalesce(b.base,0) * 0.95) AS base, m.affinity,
      m.website_url, NULL::text AS instagram_url, NULL::text AS facebook_url, NULL::text AS tiktok_url, NULL::text AS booking_url,
      NULL::text AS site_offer, NULL::text AS site_url, NULL::timestamptz AS site_checked_at, NULL::boolean AS open_now
    FROM m LEFT JOIN best_svc b ON b.merchant_id = m.id
    UNION ALL
    SELECT 'public', p.id, p.business_name, p.category, p.address, NULL, p.phone, p.latitude::float8, p.longitude::float8,
      public.geo_miles(p_user_lat, p_user_lng, p.latitude::float8, p.longitude::float8),
      NULL::text, NULL::uuid, st.price, false,
      greatest(public.pet_search_score(roots, coalesce(p.business_name,'') || ' ' || coalesce(p.category,'')) * 0.9, coalesce(st.base, 0))::float8, 0::float8,
      p.website_url, p.instagram_url, p.facebook_url, p.tiktok_url, p.booking_url,
      st.offer, st.page_url, ps.checked_at, public.pet_pro_open_now(ps.hours, public.timezone_from_address(p.address))
    FROM public_pet_pros p LEFT JOIN site st ON st.listing_id = p.id LEFT JOIN pet_pro_sites ps ON ps.listing_id = p.id
    WHERE NOT p.is_hidden AND p.reuse_confirmed AND p.linked_merchant_id IS NULL AND p.linked_vet_id IS NULL
  ),
  v_scored AS (
    SELECT *, base + affinity * 0.3 + coalesce(0.3 / (1 + dist/5), 0) AS score, max(base) OVER () AS top
    FROM v_all WHERE base >= 0.45 AND (radius IS NULL OR dist <= radius)
  ),
  prov AS (
    SELECT source, id, business_name, category, address, logo_url, phone, lat, lng, dist, matched_service, service_id, price_from, used_before, base,
      website_url, instagram_url, facebook_url, tiktok_url, booking_url, site_offer, site_url, site_checked_at, open_now,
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

-- Once an hour, and only when a website is due for a read.
SELECT cron.schedule('read-pet-pro-websites-hourly', '41 * * * *', $cron$
  SELECT private.invoke_edge_function('index-pet-pro-sites', jsonb_build_object('background', true))
  WHERE EXISTS (SELECT 1 FROM public.public_pet_pros p LEFT JOIN public.pet_pro_sites s ON s.listing_id = p.id
    WHERE p.website_url IS NOT NULL AND NOT p.is_hidden AND p.reuse_confirmed AND p.linked_merchant_id IS NULL AND p.linked_vet_id IS NULL
      AND (s.listing_id IS NULL OR s.next_check_at <= now()));
$cron$);
