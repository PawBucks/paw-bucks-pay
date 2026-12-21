CREATE TABLE public.guide_place_suggestions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 author_id uuid NOT NULL DEFAULT auth.uid(),
 guide_slug text NOT NULL DEFAULT 'pet-friendly-los-angeles' CHECK (guide_slug = 'pet-friendly-los-angeles'),
 name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
 section text NOT NULL CHECK (section IN ('parks','beaches','cafes')),
 area text NOT NULL CHECK (char_length(btrim(area)) BETWEEN 2 AND 160),
 address text NOT NULL CHECK (char_length(btrim(address)) BETWEEN 5 AND 300),
 description text NOT NULL CHECK (char_length(btrim(description)) BETWEEN 10 AND 1500),
 amenities text[] NOT NULL DEFAULT '{}' CHECK (cardinality(amenities) <= 12 AND char_length(array_to_string(amenities, ',')) <= 600),
 leash_rules text NOT NULL DEFAULT '' CHECK (char_length(leash_rules) <= 300),
 website_url text NOT NULL DEFAULT '' CHECK (website_url = '' OR (website_url ~ '^https://[^[:space:]]+$' AND char_length(website_url) <= 500)),
 status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
 review_note text NOT NULL DEFAULT '' CHECK (char_length(review_note) <= 1000),
 reviewed_by uuid,
 reviewed_at timestamptz,
 published_place_id uuid REFERENCES public.guide_places(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.guide_place_suggestions TO authenticated;
GRANT INSERT (name,section,area,address,description,amenities,leash_rules,website_url) ON public.guide_place_suggestions TO authenticated;
GRANT ALL ON public.guide_place_suggestions TO service_role;
ALTER TABLE public.guide_place_suggestions ENABLE ROW LEVEL SECURITY;
CREATE INDEX guide_place_suggestions_author_idx ON public.guide_place_suggestions(author_id,created_at DESC,id);
CREATE INDEX guide_place_suggestions_review_idx ON public.guide_place_suggestions(guide_slug,status,created_at DESC,id);
CREATE INDEX guide_place_suggestions_place_idx ON public.guide_place_suggestions(published_place_id);
CREATE INDEX guide_place_suggestions_reviewer_idx ON public.guide_place_suggestions(reviewed_by);
CREATE POLICY "Read own or admin suggestions" ON public.guide_place_suggestions FOR SELECT TO authenticated USING (author_id = (select auth.uid()) OR ((select public.caller_is_platform_admin()) AND (select public.admin_session_verified())));
CREATE POLICY "Members suggest pending places" ON public.guide_place_suggestions FOR INSERT TO authenticated WITH CHECK (author_id = (select auth.uid()) AND (select public.current_user_email_confirmed()) AND status='pending' AND reviewed_by IS NULL AND reviewed_at IS NULL AND published_place_id IS NULL AND review_note='');
CREATE FUNCTION public.review_guide_place_suggestion(p_suggestion_id uuid,p_decision text,p_note text DEFAULT '') RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.guide_place_suggestions; place_id uuid;
BEGIN
 IF NOT (public.caller_is_platform_admin() AND public.admin_session_verified()) THEN RAISE EXCEPTION 'Administrator access required' USING ERRCODE='42501'; END IF;
 IF p_decision IS NULL OR p_decision NOT IN ('approved','rejected') OR char_length(coalesce(p_note,'')) > 1000 THEN RAISE EXCEPTION 'Invalid review'; END IF;
 SELECT * INTO s FROM public.guide_place_suggestions WHERE id=p_suggestion_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Suggestion not found'; END IF;
 IF s.status <> 'pending' THEN RAISE EXCEPTION 'This suggestion has already been reviewed'; END IF;
 IF p_decision='approved' THEN
  INSERT INTO public.guide_places(guide_slug,section,name,area,description,amenities,leash_rules,map_address,is_active,verified_at)
  VALUES(s.guide_slug,s.section,btrim(s.name),btrim(s.area),btrim(s.description),s.amenities,nullif(s.leash_rules,''),s.address,true,NULL) RETURNING id INTO place_id;
 END IF;
 UPDATE public.guide_place_suggestions SET status=p_decision,review_note=coalesce(p_note,''),reviewed_by=auth.uid(),reviewed_at=now(),published_place_id=place_id WHERE id=s.id;
 RETURN place_id;
END;
$$;
REVOKE ALL ON FUNCTION public.review_guide_place_suggestion(uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.review_guide_place_suggestion(uuid,text,text) TO authenticated;