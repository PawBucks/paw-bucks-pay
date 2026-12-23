ALTER TABLE public.guide_events ADD COLUMN event_date date, ADD COLUMN end_date date, ADD COLUMN schedule text NOT NULL DEFAULT '', ADD COLUMN address text NOT NULL DEFAULT '', ADD COLUMN category text NOT NULL DEFAULT 'social', ADD COLUMN official_url text NOT NULL DEFAULT '', ADD COLUMN verified_at date;
CREATE INDEX guide_events_calendar_idx ON public.guide_events(guide_slug,is_active,event_date,id);
CREATE TABLE public.guide_event_suggestions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), author_id uuid NOT NULL DEFAULT auth.uid(), guide_slug text NOT NULL DEFAULT 'pet-friendly-los-angeles',
 name text NOT NULL, area text NOT NULL, address text NOT NULL, description text NOT NULL, category text NOT NULL DEFAULT 'social', event_date date NOT NULL, end_date date, schedule text NOT NULL DEFAULT '', website_url text NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')), review_note text NOT NULL DEFAULT '', reviewed_by uuid, reviewed_at timestamptz, published_event_id uuid REFERENCES public.guide_events(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.guide_event_suggestions TO authenticated;
GRANT INSERT(name,area,address,description,category,event_date,end_date,schedule,website_url) ON public.guide_event_suggestions TO authenticated;
GRANT ALL ON public.guide_event_suggestions TO service_role;
ALTER TABLE public.guide_event_suggestions ENABLE ROW LEVEL SECURITY;
CREATE INDEX event_suggestions_author_idx ON public.guide_event_suggestions(author_id,created_at DESC);
CREATE INDEX event_suggestions_review_idx ON public.guide_event_suggestions(guide_slug,status,created_at DESC,id);
CREATE INDEX event_suggestions_published_idx ON public.guide_event_suggestions(published_event_id);
CREATE POLICY "Read own or verified admin event suggestions" ON public.guide_event_suggestions FOR SELECT TO authenticated USING(author_id=(select auth.uid()) OR ((select public.caller_is_platform_admin()) AND (select public.admin_session_verified())));
CREATE POLICY "Confirmed members suggest pending events" ON public.guide_event_suggestions FOR INSERT TO authenticated WITH CHECK(author_id=(select auth.uid()) AND (select public.current_user_email_confirmed()) AND status='pending' AND reviewed_by IS NULL AND reviewed_at IS NULL AND published_event_id IS NULL AND review_note='');
CREATE FUNCTION public.validate_guide_event_fields() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE url text;
BEGIN
 url:=CASE WHEN TG_TABLE_NAME='guide_events' THEN to_jsonb(NEW)->>'official_url' ELSE to_jsonb(NEW)->>'website_url' END;
 IF char_length(btrim(NEW.name)) NOT BETWEEN 2 AND 120 OR char_length(btrim(NEW.area)) NOT BETWEEN 2 AND 160 OR char_length(NEW.address)>300 OR char_length(btrim(NEW.description)) NOT BETWEEN 10 AND 1500 OR char_length(NEW.schedule)>300 OR NEW.category NOT IN ('social','adoption','training','wellness','festival','fundraiser') OR (NEW.end_date IS NOT NULL AND (NEW.event_date IS NULL OR NEW.end_date<NEW.event_date)) OR char_length(url)>500 OR (url<>'' AND url !~ '^https://[^/@[:space:]]+(\/[^[:space:]]*)?$') THEN RAISE EXCEPTION 'Invalid event details'; END IF;
 IF TG_TABLE_NAME='guide_event_suggestions' THEN
  IF char_length(btrim(NEW.address))<5 OR url='' OR NEW.event_date IS NULL THEN RAISE EXCEPTION 'Event date, location and organizer link required'; END IF;
  IF TG_OP='INSERT' AND NEW.event_date < (now() AT TIME ZONE 'America/Los_Angeles')::date THEN RAISE EXCEPTION 'Choose an upcoming event date'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_event_suggestion BEFORE INSERT OR UPDATE ON public.guide_event_suggestions FOR EACH ROW EXECUTE FUNCTION public.validate_guide_event_fields();
CREATE TRIGGER validate_event_fields BEFORE INSERT OR UPDATE ON public.guide_events FOR EACH ROW EXECUTE FUNCTION public.validate_guide_event_fields();
CREATE FUNCTION public.review_guide_event_suggestion(p_suggestion_id uuid,p_decision text,p_note text DEFAULT '',p_changes jsonb DEFAULT '{}'::jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.guide_event_suggestions; event_id uuid;
BEGIN
 IF NOT (public.caller_is_platform_admin() AND public.admin_session_verified()) THEN RAISE EXCEPTION 'Administrator access required' USING ERRCODE='42501'; END IF;
 IF p_decision IS NULL OR p_decision NOT IN ('approved','rejected') OR char_length(coalesce(p_note,''))>1000 OR jsonb_typeof(p_changes)<>'object' OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_changes) k WHERE k NOT IN ('name','area','address','description','category','event_date','end_date','schedule','website_url')) THEN RAISE EXCEPTION 'Invalid review'; END IF;
 SELECT * INTO s FROM public.guide_event_suggestions WHERE id=p_suggestion_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Suggestion not found'; END IF;
 IF s.status<>'pending' THEN RAISE EXCEPTION 'Suggestion already reviewed'; END IF;
 s:=jsonb_populate_record(s,p_changes);
 IF p_decision='approved' THEN
  IF s.event_date < (now() AT TIME ZONE 'America/Los_Angeles')::date THEN RAISE EXCEPTION 'Event has passed; update the date before publishing'; END IF;
  INSERT INTO public.guide_events(guide_slug,name,area,address,description,category,event_date,end_date,schedule,official_url,verified_at,is_active)
  VALUES(s.guide_slug,s.name,s.area,s.address,s.description,s.category,s.event_date,s.end_date,s.schedule,s.website_url,(now() AT TIME ZONE 'America/Los_Angeles')::date,true) RETURNING id INTO event_id;
 END IF;
 UPDATE public.guide_event_suggestions SET name=s.name,area=s.area,address=s.address,description=s.description,category=s.category,event_date=s.event_date,end_date=s.end_date,schedule=s.schedule,website_url=s.website_url,status=p_decision,review_note=coalesce(p_note,''),reviewed_by=auth.uid(),reviewed_at=now(),published_event_id=event_id WHERE id=s.id;
 RETURN event_id;
END $$;
REVOKE ALL ON FUNCTION public.review_guide_event_suggestion(uuid,text,text,jsonb) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.review_guide_event_suggestion(uuid,text,text,jsonb) TO authenticated,service_role;