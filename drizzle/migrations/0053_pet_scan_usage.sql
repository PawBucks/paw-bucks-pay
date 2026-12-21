CREATE TABLE public.pet_scan_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,
  visitor_hash text,
  outcome text NOT NULL DEFAULT 'started',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pet_scan_usage_who CHECK (user_id IS NOT NULL OR visitor_hash IS NOT NULL)
);
CREATE INDEX pet_scan_usage_user_idx ON public.pet_scan_usage (user_id, created_at DESC) WHERE user_id IS NOT NULL;
CREATE INDEX pet_scan_usage_visitor_idx ON public.pet_scan_usage (visitor_hash, created_at DESC) WHERE visitor_hash IS NOT NULL;
CREATE INDEX pet_scan_usage_created_idx ON public.pet_scan_usage (created_at);
REVOKE ALL ON public.pet_scan_usage FROM anon, authenticated;
GRANT ALL ON public.pet_scan_usage TO service_role;
ALTER TABLE public.pet_scan_usage ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.pet_scan_usage IS 'Counts pet photo scans per member or per hashed visitor so the scan cannot be abused. No photos or scan results are stored. Written only by the scan-pet function.';