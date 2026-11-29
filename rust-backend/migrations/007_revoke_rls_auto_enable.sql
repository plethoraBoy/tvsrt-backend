-- Supabase security advisory: rls_auto_enable() is SECURITY DEFINER and was
-- executable by anon/authenticated over PostgREST. The Rust backend does not
-- call it; revoke the public grants. Non-destructive, reversible by re-granting.
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
