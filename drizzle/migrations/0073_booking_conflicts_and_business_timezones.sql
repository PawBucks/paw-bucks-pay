CREATE INDEX IF NOT EXISTS idx_service_bookings_merchant_date ON public.service_bookings(merchant_id, booking_date);

-- One conflict rule, used by the booking trigger and by search openings. Times are minutes from midnight.
CREATE OR REPLACE FUNCTION public.booking_time_taken(_service_id uuid, _date date, _start_min int, _end_min int, _exclude uuid DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(sum(CASE WHEN b.service_id = s.id THEN 1 ELSE greatest(coalesce(s.max_capacity,1),1) END),0) >= greatest(coalesce(max(s.max_capacity),1),1)
  FROM merchant_services s JOIN service_bookings b ON b.merchant_id = s.merchant_id
  WHERE s.id = _service_id AND b.booking_date = _date AND b.status <> 'cancelled' AND b.id IS DISTINCT FROM _exclude
    AND _start_min < (extract(epoch FROM b.end_time)/60)::int + coalesce(s.buffer_minutes,0)
    AND _end_min > (extract(epoch FROM b.start_time)/60)::int
$$;
REVOKE ALL ON FUNCTION public.booking_time_taken(uuid,date,int,int,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.booking_time_taken(uuid,date,int,int,uuid) TO service_role;

-- Taken times only: no customer, pet, price or booking id. Weight/capacity let the screen apply the same rule.
CREATE OR REPLACE FUNCTION public.get_service_busy_times(_service_id uuid, _date date, _exclude_booking uuid DEFAULT NULL)
RETURNS TABLE(start_min int, end_min int, weight int, capacity int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT (extract(epoch FROM b.start_time)/60)::int,
    (extract(epoch FROM b.end_time)/60)::int + coalesce(s.buffer_minutes,0),
    CASE WHEN b.service_id = s.id THEN 1 ELSE greatest(coalesce(s.max_capacity,1),1) END,
    greatest(coalesce(s.max_capacity,1),1)
  FROM merchant_services s JOIN service_bookings b ON b.merchant_id = s.merchant_id
  WHERE s.id = _service_id AND b.booking_date = _date AND _date >= current_date - 1 AND b.status <> 'cancelled'
    AND (EXISTS (SELECT 1 FROM merchants_public p WHERE p.id = s.merchant_id AND p.approval_status = 'approved' AND NOT coalesce(p.is_paused,false))
      OR EXISTS (SELECT 1 FROM merchants m WHERE m.id = s.merchant_id AND m.user_id = auth.uid()))
    AND NOT (_exclude_booking IS NOT NULL AND b.id = _exclude_booking AND auth.uid() IS NOT NULL
      AND (b.user_id = auth.uid() OR EXISTS (SELECT 1 FROM merchants m WHERE m.id = b.merchant_id AND m.user_id = auth.uid())))
  ORDER BY 1
$$;
REVOKE ALL ON FUNCTION public.get_service_busy_times(uuid,date,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_service_busy_times(uuid,date,uuid) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.enforce_booking_not_taken() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NEW.status NOT IN ('pending','confirmed') THEN RETURN NEW; END IF;
  -- Confirming or editing an existing booking without moving it is always allowed.
  IF TG_OP = 'UPDATE' AND OLD.status <> 'cancelled'
    AND (NEW.merchant_id, NEW.service_id, NEW.booking_date, NEW.start_time, NEW.end_time)
      IS NOT DISTINCT FROM (OLD.merchant_id, OLD.service_id, OLD.booking_date, OLD.start_time, OLD.end_time) THEN RETURN NEW; END IF;
  -- Two people booking at the same moment are handled one after the other.
  PERFORM pg_advisory_xact_lock(hashtextextended('booking:' || NEW.merchant_id::text || NEW.booking_date::text, 0));
  IF public.booking_time_taken(NEW.service_id, NEW.booking_date, (extract(epoch FROM NEW.start_time)/60)::int, (extract(epoch FROM NEW.end_time)/60)::int, NEW.id) THEN
    RAISE EXCEPTION 'That time is already taken. Please choose another time.' USING ERRCODE = '23P01';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.enforce_booking_not_taken() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER enforce_booking_not_taken BEFORE INSERT OR UPDATE OF merchant_id, service_id, booking_date, start_time, end_time, status
  ON public.service_bookings FOR EACH ROW EXECUTE FUNCTION public.enforce_booking_not_taken();

CREATE OR REPLACE FUNCTION public.service_next_opening(_service_id uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  s record; tz text; today date; d date; ov record; has_ov bool; sp_n int; sp_closed bool; slot int; earliest timestamptz;
BEGIN
  SELECT ms.merchant_id, ms.duration_minutes AS dur,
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

  -- The booking calendar starts tomorrow, so search must not promise today.
  FOR d IN SELECT today + n FROM generate_series(1,14) n LOOP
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
      AND NOT booking_time_taken(_service_id, d, g, g + s.dur);
    IF slot IS NOT NULL THEN
      RETURN jsonb_build_object('date', to_char(d,'YYYY-MM-DD'), 'time', to_char(make_interval(mins => slot),'HH24:MI'));
    END IF;
  END LOOP;
  RETURN NULL;
END $function$;

-- Time zone from the state before the ZIP code. States with two zones use the one most people live in; owners can change it.
CREATE OR REPLACE FUNCTION public.timezone_from_address(_address text) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path TO 'public' AS $$
DECLARE raw text; words text[]; cand text; z text;
BEGIN
  raw := upper(trim((regexp_match(coalesce(_address,''), '([A-Za-z][A-Za-z .]*)[., ]+[0-9]{5}(-[0-9]{4})?[^0-9]*$'))[1], ' .'));
  IF raw IS NULL OR raw = '' THEN RETURN NULL; END IF;
  words := regexp_split_to_array(raw, '\s+');
  FOREACH cand IN ARRAY ARRAY[raw, array_to_string(words[greatest(array_length(words,1)-1,1):], ' '), words[array_length(words,1)]] LOOP
    z := CASE
      WHEN cand IN ('CA','CALIFORNIA','WA','WASHINGTON','OR','OREGON','NV','NEVADA') THEN 'America/Los_Angeles'
      WHEN cand IN ('AZ','ARIZONA') THEN 'America/Phoenix'
      WHEN cand IN ('CO','COLORADO','UT','UTAH','NM','NEW MEXICO','WY','WYOMING','MT','MONTANA','ID','IDAHO') THEN 'America/Denver'
      WHEN cand IN ('TX','TEXAS','IL','ILLINOIS','WI','WISCONSIN','MN','MINNESOTA','IA','IOWA','MO','MISSOURI','AR','ARKANSAS','LA','LOUISIANA','MS','MISSISSIPPI','AL','ALABAMA','TN','TENNESSEE','OK','OKLAHOMA','KS','KANSAS','NE','NEBRASKA','SD','SOUTH DAKOTA','ND','NORTH DAKOTA') THEN 'America/Chicago'
      WHEN cand IN ('AK','ALASKA') THEN 'America/Anchorage'
      WHEN cand IN ('HI','HAWAII') THEN 'Pacific/Honolulu'
      WHEN cand IN ('NY','NEW YORK','NJ','NEW JERSEY','CT','CONNECTICUT','MA','MASSACHUSETTS','RI','RHODE ISLAND','VT','VERMONT','NH','NEW HAMPSHIRE','ME','MAINE','PA','PENNSYLVANIA','DE','DELAWARE','MD','MARYLAND','DC','VA','VIRGINIA','WV','WEST VIRGINIA','NC','NORTH CAROLINA','SC','SOUTH CAROLINA','GA','GEORGIA','FL','FLORIDA','OH','OHIO','MI','MICHIGAN','IN','INDIANA','KY','KENTUCKY') THEN 'America/New_York'
    END;
    IF z IS NOT NULL THEN RETURN z; END IF;
  END LOOP;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.set_merchant_timezone() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE z text := public.timezone_from_address(NEW.address);
BEGIN
  IF z IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF coalesce(NEW.timezone,'America/New_York') = 'America/New_York' THEN NEW.timezone := z; END IF;
  -- After a move, follow the new address unless the owner had picked a different zone.
  ELSIF NEW.address IS DISTINCT FROM OLD.address AND NEW.timezone IS NOT DISTINCT FROM OLD.timezone
    AND coalesce(OLD.timezone,'America/New_York') = coalesce(public.timezone_from_address(OLD.address),'America/New_York') THEN
    NEW.timezone := z;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER set_merchant_timezone BEFORE INSERT OR UPDATE OF address ON public.merchants
  FOR EACH ROW EXECUTE FUNCTION public.set_merchant_timezone();

UPDATE public.merchants SET timezone = public.timezone_from_address(address)
WHERE coalesce(timezone,'America/New_York') = 'America/New_York' AND public.timezone_from_address(address) IS NOT NULL
  AND public.timezone_from_address(address) <> 'America/New_York';