DO $do$
DECLARE
  v_def text;
  v_new text;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_def
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'get_admin_analytics';

  IF v_def IS NULL THEN
    RAISE EXCEPTION 'get_admin_analytics not found';
  END IF;

  v_new := regexp_replace(
    v_def,
    'NOT \(\s*public\.has_role\(auth\.uid\(\), ''admin''::app_role\)\s*OR public\.has_role\(auth\.uid\(\), ''superadmin''::app_role\)\s*\)',
    'NOT public.is_superadmin(auth.uid())'
  );

  IF v_new = v_def THEN
    RAISE EXCEPTION 'get_admin_analytics role check not found; nothing changed';
  END IF;

  EXECUTE v_new;
END
$do$;

REVOKE ALL ON FUNCTION public.get_admin_analytics() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_analytics() TO authenticated, service_role;