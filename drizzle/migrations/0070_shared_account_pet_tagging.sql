CREATE FUNCTION private.can_tag_pet(p_author uuid, p_owner uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT p_author = p_owner OR (
    EXISTS (SELECT 1 FROM public.shared_account_members s WHERE s.status = 'accepted'
      AND ((s.member_id = p_author AND s.owner_id = p_owner) OR (s.owner_id = p_author AND s.member_id = p_owner)))
    AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id IN (p_author, p_owner) AND p.is_banned)
  );
$$;
REVOKE ALL ON FUNCTION private.can_tag_pet(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.get_taggable_pets() RETURNS TABLE(id uuid, name text, owner_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT pet.id, pet.name, CASE WHEN pet.user_id = auth.uid() THEN NULL ELSE COALESCE(NULLIF(trim(o.full_name), ''), 'Shared account') END
  FROM public.pet_profiles pet
  LEFT JOIN public.profiles o ON o.id = pet.user_id
  WHERE auth.uid() IS NOT NULL
    AND pet.user_id IN (
      SELECT auth.uid()
      UNION SELECT s.owner_id FROM public.shared_account_members s WHERE s.member_id = auth.uid() AND s.status = 'accepted'
      UNION SELECT s.member_id FROM public.shared_account_members s WHERE s.owner_id = auth.uid() AND s.status = 'accepted')
    AND private.can_tag_pet(auth.uid(), pet.user_id)
  ORDER BY (pet.user_id <> auth.uid()), pet.name, pet.id;
$$;
REVOKE ALL ON FUNCTION public.get_taggable_pets() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_taggable_pets() TO authenticated, service_role;

-- Acceptance must come from the invited person: tagging now reaches members' pets too.
CREATE OR REPLACE FUNCTION public.shared_account_members_guard_acceptance() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF auth.uid() IS NOT NULL AND NEW.status <> 'pending' THEN
      RAISE EXCEPTION 'The invited person must accept the invitation' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.status = 'accepted' AND (OLD.status IS DISTINCT FROM 'accepted' OR (NEW.member_id IS NOT NULL AND NEW.member_id IS DISTINCT FROM OLD.member_id)) THEN
    IF auth.uid() IS NOT NULL AND auth.uid() IS DISTINCT FROM NEW.member_id THEN
      RAISE EXCEPTION 'The invited person must accept the invitation' USING ERRCODE = '42501';
    END IF;
    IF auth.uid() IS NOT NULL AND OLD.status <> 'pending' THEN
      RAISE EXCEPTION 'This invitation is no longer open' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = OLD.owner_id AND p.is_banned = true) THEN
      RAISE EXCEPTION 'This invitation is no longer available' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $function$;
CREATE TRIGGER trg_shared_account_members_guard_insert BEFORE INSERT ON public.shared_account_members
  FOR EACH ROW EXECUTE FUNCTION public.shared_account_members_guard_acceptance();

CREATE OR REPLACE FUNCTION public.community_validate_content() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE display_name text; photo text; kind public.community_author_role; pn text; pet_owner_id uuid; biz text; biz_logo text;
BEGIN
IF current_setting('app.community_moderator',true)='true' AND (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'superadmin')) THEN RETURN NEW; END IF;
-- Deleting a pet only clears the tag on posts, including posts written by other people on the shared account.
IF TG_TABLE_NAME='community_posts' AND TG_OP='UPDATE' THEN
  IF OLD.pet_id IS NOT NULL AND NEW.pet_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.pet_profiles WHERE id=OLD.pet_id)
    AND to_jsonb(NEW)-ARRAY['pet_id','updated_at','tagged_label']=to_jsonb(OLD)-ARRAY['pet_id','updated_at','tagged_label'] THEN
    NEW.pet_name:=NULL; RETURN NEW;
  END IF;
END IF;
IF auth.uid() IS NOT NULL AND (NEW.author_id<>auth.uid() OR public.is_user_banned(auth.uid())) THEN RAISE EXCEPTION 'Not authorized'; END IF;
IF length(trim(NEW.text))=0 OR length(NEW.text)>4000 THEN RAISE EXCEPTION 'Content must be between 1 and 4000 characters'; END IF;
SELECT COALESCE(full_name,'Member'),avatar_url,CASE WHEN user_type='merchant' THEN 'merchant'::public.community_author_role ELSE 'pet_owner'::public.community_author_role END INTO display_name,photo,kind FROM public.profiles WHERE id=NEW.author_id;
IF TG_TABLE_NAME='community_posts' AND NEW.merchant_id IS NOT NULL THEN
  SELECT business_name, logo_url INTO biz, biz_logo FROM public.merchants WHERE id=NEW.merchant_id AND user_id=NEW.author_id;
  IF biz IS NULL THEN RAISE EXCEPTION 'Not authorized'; END IF;
  display_name:=biz; photo:=COALESCE(biz_logo,photo); kind:='merchant';
END IF;
NEW.author_name:=COALESCE(display_name,'Member');
IF TG_TABLE_NAME <> 'guide_place_tips' THEN NEW.author_photo_url:=photo; NEW.author_role:=COALESCE(kind,'pet_owner'); END IF;
IF TG_TABLE_NAME='community_posts' THEN
IF NEW.post_kind NOT IN ('update','milestone','funny','question') OR length(COALESCE(NEW.location_label,''))>120 THEN RAISE EXCEPTION 'Invalid post details'; END IF;
IF NEW.pet_id IS NOT NULL THEN
  SELECT name,user_id INTO pn,pet_owner_id FROM public.pet_profiles WHERE id=NEW.pet_id;
  IF pn IS NULL THEN RAISE EXCEPTION 'Choose a pet on your account'; END IF;
  -- An existing tag stays valid if shared access ends later.
  IF TG_OP='INSERT' OR NEW.pet_id IS DISTINCT FROM OLD.pet_id THEN
    IF NOT private.can_tag_pet(NEW.author_id,pet_owner_id) THEN RAISE EXCEPTION 'Choose a pet on your account'; END IF;
  END IF;
  NEW.pet_name:=pn;
ELSE NEW.pet_name:=NULL; END IF;
IF auth.uid() IS NOT NULL AND current_setting('app.business_update_sync',true) IS DISTINCT FROM 'true' AND ((TG_OP='INSERT' AND NEW.is_hidden) OR (TG_OP='UPDATE' AND NEW.is_hidden IS DISTINCT FROM OLD.is_hidden)) THEN RAISE EXCEPTION 'Moderation is server controlled'; END IF;
IF auth.uid() IS NOT NULL AND current_setting('app.business_update_sync',true) IS DISTINCT FROM 'true' AND (NEW.merchant_update_id IS NOT NULL AND (TG_OP='INSERT' OR NEW.merchant_update_id IS DISTINCT FROM OLD.merchant_update_id)) THEN RAISE EXCEPTION 'Business updates are published from the business profile'; END IF;
END IF;
IF TG_TABLE_NAME <> 'community_comments' THEN
IF NEW.media_path IS NOT NULL AND split_part(NEW.media_path,'/',1)<>NEW.author_id::text THEN RAISE EXCEPTION 'Invalid media owner'; END IF;
END IF;
RETURN NEW;
END $function$;