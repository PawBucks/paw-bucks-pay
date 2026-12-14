ALTER TABLE public.community_posts
  ADD COLUMN IF NOT EXISTS merchant_update_id uuid UNIQUE REFERENCES public.merchant_updates(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS merchant_id uuid REFERENCES public.merchants(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS community_posts_merchant_idx ON public.community_posts(merchant_id);

CREATE OR REPLACE FUNCTION public.community_validate_content() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE display_name text; photo text; kind public.community_author_role; pn text; biz text; biz_logo text;
BEGIN
IF current_setting('app.community_moderator',true)='true' AND (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'superadmin')) THEN RETURN NEW; END IF;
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
IF NEW.pet_id IS NOT NULL THEN SELECT name INTO pn FROM public.pet_profiles WHERE id=NEW.pet_id AND user_id=NEW.author_id; IF pn IS NULL THEN RAISE EXCEPTION 'Choose your own pet'; END IF; NEW.pet_name:=pn; ELSE NEW.pet_name:=NULL; END IF;
IF auth.uid() IS NOT NULL AND current_setting('app.business_update_sync',true) IS DISTINCT FROM 'true' AND ((TG_OP='INSERT' AND NEW.is_hidden) OR (TG_OP='UPDATE' AND NEW.is_hidden IS DISTINCT FROM OLD.is_hidden)) THEN RAISE EXCEPTION 'Moderation is server controlled'; END IF;
IF auth.uid() IS NOT NULL AND current_setting('app.business_update_sync',true) IS DISTINCT FROM 'true' AND (NEW.merchant_update_id IS NOT NULL AND (TG_OP='INSERT' OR NEW.merchant_update_id IS DISTINCT FROM OLD.merchant_update_id)) THEN RAISE EXCEPTION 'Business updates are published from the business profile'; END IF;
END IF;
IF TG_TABLE_NAME <> 'community_comments' THEN
IF NEW.media_path IS NOT NULL AND split_part(NEW.media_path,'/',1)<>NEW.author_id::text THEN RAISE EXCEPTION 'Invalid media owner'; END IF;
END IF;
RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS community_posts_validate ON public.community_posts;
CREATE TRIGGER community_posts_validate BEFORE INSERT OR UPDATE OF text,author_id,author_name,author_role,author_photo_url,post_kind,pet_id,pet_name,location_label,media_path,media_url,media_type,is_hidden,merchant_id,merchant_update_id ON public.community_posts FOR EACH ROW EXECUTE FUNCTION public.community_validate_content();

CREATE OR REPLACE FUNCTION public.merchant_updates_sync_feed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE owner uuid;
BEGIN
  PERFORM set_config('app.business_update_sync','true',true);
  IF TG_OP='INSERT' THEN
    SELECT user_id INTO owner FROM public.merchants WHERE id=NEW.merchant_id;
    IF owner IS NOT NULL THEN
      INSERT INTO public.community_posts(author_id,author_name,text,post_kind,category,merchant_id,merchant_update_id,is_hidden,tagged_type,tagged_id,created_at)
      VALUES (owner,'Business',left(NEW.title||E'\n\n'||NEW.body||COALESCE(E'\n\n'||NEW.link_url,''),4000),'update','general',NEW.merchant_id,NEW.id,NEW.is_hidden,'merchant',NEW.merchant_id,NEW.created_at)
      ON CONFLICT (merchant_update_id) DO NOTHING;
    END IF;
  ELSE
    UPDATE public.community_posts
       SET text=left(NEW.title||E'\n\n'||NEW.body||COALESCE(E'\n\n'||NEW.link_url,''),4000), is_hidden=NEW.is_hidden
     WHERE merchant_update_id=NEW.id;
  END IF;
  PERFORM set_config('app.business_update_sync','false',true);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.merchant_updates_sync_feed() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS merchant_updates_sync_feed ON public.merchant_updates;
CREATE TRIGGER merchant_updates_sync_feed AFTER INSERT OR UPDATE OF title,body,link_url,is_hidden ON public.merchant_updates FOR EACH ROW EXECUTE FUNCTION public.merchant_updates_sync_feed();

CREATE POLICY posts_business_visible ON public.community_posts AS RESTRICTIVE FOR SELECT TO authenticated
USING (merchant_id IS NULL OR author_id=(select auth.uid()) OR EXISTS (SELECT 1 FROM public.merchants m WHERE m.id=merchant_id AND m.approval_status='approved' AND m.is_paused=false));

INSERT INTO public.community_posts(author_id,author_name,text,post_kind,category,merchant_id,merchant_update_id,is_hidden,tagged_type,tagged_id,created_at)
SELECT m.user_id,'Business',left(u.title||E'\n\n'||u.body||COALESCE(E'\n\n'||u.link_url,''),4000),'update','general',u.merchant_id,u.id,u.is_hidden,'merchant',u.merchant_id,u.created_at
FROM public.merchant_updates u JOIN public.merchants m ON m.id=u.merchant_id
WHERE m.user_id IS NOT NULL
ON CONFLICT (merchant_update_id) DO NOTHING;