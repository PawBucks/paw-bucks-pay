ALTER POLICY posts_business_visible ON public.community_posts
USING (
  merchant_id IS NULL
  OR author_id = (select auth.uid())
  OR EXISTS (
    SELECT 1 FROM public.merchants_public m
    WHERE m.id = community_posts.merchant_id
      AND m.approval_status = 'approved'
      AND m.is_paused = false
  )
);

ALTER POLICY "Public reads active updates of approved businesses" ON public.merchant_updates
USING (
  is_hidden = false
  AND (expires_at IS NULL OR expires_at > now())
  AND EXISTS (
    SELECT 1 FROM public.merchants_public m
    WHERE m.id = merchant_updates.merchant_id
      AND m.approval_status = 'approved'
      AND m.is_paused = false
  )
);