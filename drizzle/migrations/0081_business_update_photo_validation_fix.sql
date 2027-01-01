CREATE OR REPLACE FUNCTION public.validate_business_update_photo() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE business_owner uuid;
BEGIN
IF NEW.photo_path IS NOT NULL THEN
SELECT user_id INTO business_owner FROM public.merchants WHERE id=NEW.merchant_id;
IF NOT EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='community-media' AND o.name=NEW.photo_path AND split_part(o.name,'/',1)=business_owner::text AND o.metadata->>'mimetype' IN ('image/jpeg','image/png','image/webp') AND COALESCE((o.metadata->>'size')::bigint,0)<=10485760) THEN RAISE EXCEPTION 'Upload your own JPEG, PNG or WebP photo before posting (up to 10 MB)'; END IF;
END IF;
RETURN NEW;
END $$;