ALTER TABLE public.public_pet_pros
  ADD COLUMN google_place_id text CHECK (google_place_id IS NULL OR google_place_id ~ '^[A-Za-z0-9_-]{5,200}$');
CREATE UNIQUE INDEX public_pet_pros_google_place_id_key ON public.public_pet_pros (google_place_id) WHERE google_place_id IS NOT NULL;

-- A claimed listing's page forwards to the business profile, but only when that business is publicly visible.
CREATE OR REPLACE FUNCTION public.public_pet_pro_claimed_profile(_listing_id uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT m.id FROM public.public_pet_pros p
  JOIN public.merchants m ON m.id = p.linked_merchant_id
  WHERE p.id = _listing_id AND NOT p.is_hidden
    AND m.approval_status = 'approved' AND COALESCE(m.is_paused, false) = false
$$;
REVOKE ALL ON FUNCTION public.public_pet_pro_claimed_profile(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_pet_pro_claimed_profile(uuid) TO anon, authenticated, service_role;

-- One-step approval: connects the claimant's existing business account, or creates one from the listing.
CREATE OR REPLACE FUNCTION public.approve_pet_pro_claim(_claim_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  c public.pet_pro_claims;
  l public.public_pet_pros;
  v_merchant uuid;
  v_vet uuid;
  v_created boolean := false;
  v_type text;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'superadmin')) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO c FROM public.pet_pro_claims WHERE id = _claim_id FOR UPDATE;
  IF NOT FOUND OR c.status <> 'pending' THEN RAISE EXCEPTION 'Pending claim not found'; END IF;
  SELECT * INTO l FROM public.public_pet_pros WHERE id = c.listing_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Listing not found'; END IF;
  IF l.linked_merchant_id IS NOT NULL OR l.linked_vet_id IS NOT NULL THEN
    RAISE EXCEPTION 'This listing is already claimed';
  END IF;

  IF l.category = 'veterinary' THEN
    SELECT id INTO v_vet FROM public.partner_vets WHERE user_id = c.user_id ORDER BY created_at LIMIT 1;
  END IF;

  IF v_vet IS NULL THEN
    SELECT id INTO v_merchant FROM public.merchants WHERE user_id = c.user_id;
    IF v_merchant IS NULL THEN
      v_type := CASE l.category
        WHEN 'pet store' THEN 'pet_store'
        WHEN 'mobile grooming' THEN 'mobile_groomer'
        WHEN 'walking' THEN 'walker'
        WHEN 'pet sitting' THEN 'sitter'
        ELSE replace(l.category, ' ', '_') END;
      INSERT INTO public.merchants (user_id, business_name, business_type, business_categories, address, phone, email,
        contact_person, website_url, latitude, longitude, instagram_url, facebook_url, storefront_slug)
      VALUES (c.user_id, l.business_name, v_type, ARRAY[v_type], l.address, l.phone, COALESCE(l.email, c.contact_email),
        c.contact_name, l.website_url, l.latitude, l.longitude, l.instagram_url, l.facebook_url,
        public.generate_storefront_slug(l.business_name))
      RETURNING id INTO v_merchant;
      -- Approved as a second step so the claimant receives the standard approval message.
      UPDATE public.merchants SET approval_status = 'approved', approved_at = now(), approved_by = auth.uid() WHERE id = v_merchant;
      UPDATE public.profiles SET user_type = 'merchant' WHERE id = c.user_id AND user_type = 'pet_owner';
      v_created := true;
    END IF;
  END IF;

  UPDATE public.public_pet_pros SET linked_merchant_id = v_merchant, linked_vet_id = v_vet, updated_at = now() WHERE id = l.id;
  UPDATE public.pet_pro_claims SET status = 'approved', reviewer_id = auth.uid(), reviewed_at = now() WHERE id = _claim_id;
  UPDATE public.pet_pro_claims SET status = 'rejected', reviewer_id = auth.uid(), reviewed_at = now()
    WHERE listing_id = l.id AND status = 'pending' AND id <> _claim_id;
  INSERT INTO public.notifications (user_id, title, message, category, link_url, is_read)
  VALUES (c.user_id, 'Listing claim approved',
    'Your claim for ' || l.business_name || ' was approved. Your business account is ready to manage.',
    'transactional', '/merchant-dashboard', false);

  RETURN jsonb_build_object('merchant_id', v_merchant, 'vet_id', v_vet, 'created', v_created);
END;
$$;
REVOKE ALL ON FUNCTION public.approve_pet_pro_claim(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_pet_pro_claim(uuid) TO authenticated, service_role;