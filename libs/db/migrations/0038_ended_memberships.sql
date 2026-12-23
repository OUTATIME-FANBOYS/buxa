-- The camps where the signed-in person's access has ended (an expiry date in the past).
--
-- Camp lists and row-level security skip an ended membership on purpose, so a person whose access has ended cannot see that the row
-- exists. Sign-in needs to tell that person "your access ended" instead of dropping them into a camp area that cannot load, so this
-- returns just the camp name for the caller's own ended memberships. It reads the signed-in user (current_user_id) and takes no
-- argument, so a caller cannot ask about anyone else.
CREATE FUNCTION public.buxa_ended_memberships_of() RETURNS TABLE(org_name text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT o.name
    FROM org_members m JOIN orgs o ON o.id = m.org_id
   WHERE m.user_id = current_user_id() AND m.expires_at IS NOT NULL AND m.expires_at <= now()
   ORDER BY m.expires_at DESC;
$$;

REVOKE ALL ON FUNCTION public.buxa_ended_memberships_of() FROM PUBLIC;
GRANT ALL ON FUNCTION public.buxa_ended_memberships_of() TO buxa_app;
