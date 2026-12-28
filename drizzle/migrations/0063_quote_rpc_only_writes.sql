REVOKE ALL ON public.care_quote_requests,public.care_quote_recipients FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.care_quote_requests,public.care_quote_recipients TO authenticated;
GRANT ALL ON public.care_quote_requests,public.care_quote_recipients TO service_role;