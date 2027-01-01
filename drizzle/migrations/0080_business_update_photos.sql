ALTER TABLE public.merchant_updates ADD COLUMN photo_path text;
CREATE OR REPLACE FUNCTION public.validate_business_update_photo() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE owner_id uuid;
BEGIN
IF NEW.photo_path IS NOT NULL THEN
SELECT user_id INTO owner_id FROM public.merchants WHERE id=NEW.merchant_id;
IF NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='community-media' AND name=NEW.photo_path AND split_part(name,'/',1)=owner_id::text AND metadata->>'mimetype' IN ('image/jpeg','image/png','image/webp')) THEN RAISE EXCEPTION 'Upload your own JPEG, PNG or WebP photo before posting'; END IF;
END IF;
RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.validate_business_update_photo() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER validate_business_update_photo BEFORE INSERT OR UPDATE OF photo_path ON public.merchant_updates FOR EACH ROW EXECUTE FUNCTION public.validate_business_update_photo();
CREATE OR REPLACE FUNCTION public.merchant_updates_sync_feed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE owner uuid;
BEGIN
PERFORM set_config('app.business_update_sync','true',true);
IF TG_OP='INSERT' THEN
SELECT user_id INTO owner FROM public.merchants WHERE id=NEW.merchant_id;
IF owner IS NOT NULL THEN
INSERT INTO public.community_posts(author_id,author_name,text,post_kind,category,merchant_id,merchant_update_id,is_hidden,is_promoted,tagged_type,tagged_id,created_at,media_path,media_type)
VALUES(owner,'Business',left(NEW.title||E'\n\n'||NEW.body||COALESCE(E'\n\n'||NEW.link_url,''),4000),'update','general',NEW.merchant_id,NEW.id,NEW.is_hidden,NEW.is_promoted,'merchant',NEW.merchant_id,NEW.created_at,NEW.photo_path,CASE WHEN NEW.photo_path IS NOT NULL THEN 'image' ELSE NULL END)
ON CONFLICT(merchant_update_id) DO NOTHING;
END IF;
ELSE
UPDATE public.community_posts SET text=left(NEW.title||E'\n\n'||NEW.body||COALESCE(E'\n\n'||NEW.link_url,''),4000),is_hidden=NEW.is_hidden,media_path=NEW.photo_path,media_type=CASE WHEN NEW.photo_path IS NOT NULL THEN 'image' ELSE NULL END WHERE merchant_update_id=NEW.id;
END IF;
PERFORM set_config('app.business_update_sync','false',true);
RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS merchant_updates_sync_feed ON public.merchant_updates;
CREATE TRIGGER merchant_updates_sync_feed AFTER INSERT OR UPDATE OF title,body,link_url,is_hidden,photo_path ON public.merchant_updates FOR EACH ROW EXECUTE FUNCTION public.merchant_updates_sync_feed();
CREATE FUNCTION public.get_business_profile_photos(p_merchant_id uuid) RETURNS TABLE(id uuid,media_path text,media_url text,created_at timestamptz) LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
SELECT p.id,p.media_path,p.media_url,p.created_at FROM public.community_posts p JOIN public.merchants_public m ON m.id=p_merchant_id AND m.user_id=p.author_id WHERE auth.uid() IS NOT NULL AND p.media_type='image' AND NOT p.is_hidden AND (p.merchant_id IS NULL OR p.merchant_id=m.id) AND (p.media_path IS NOT NULL OR p.media_url IS NOT NULL) ORDER BY p.created_at DESC,p.id DESC LIMIT 20;
$$;
REVOKE ALL ON FUNCTION public.get_business_profile_photos(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_business_profile_photos(uuid) TO authenticated,service_role;