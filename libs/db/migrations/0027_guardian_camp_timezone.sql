-- Guardians see a camp's times in the camp's own time zone, the same as the camp's staff do. The guardian's camp list now carries
-- the camp's timezone. Expand, not replace: buxa_guardian_camps_v1 (0023) stays so a release still running the old code keeps
-- working. The server reads v2. v1 is dropped later, in a migration that names the release that stopped using it.

CREATE FUNCTION public.buxa_guardian_camps_v2() RETURNS TABLE(org_id uuid, org_name text, org_timezone text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT DISTINCT o.id, o.name, o.timezone
    FROM public.guardian_logins gl
    JOIN public.people me ON me.org_id = gl.org_id AND me.id = gl.person_id AND me.archived_at IS NULL
    JOIN public.household_members g ON g.org_id = me.org_id AND g.person_id = me.id AND g.is_guardian
    JOIN public.household_members c ON c.org_id = g.org_id AND c.household_id = g.household_id AND NOT c.is_guardian
    JOIN public.people child ON child.org_id = c.org_id AND child.id = c.person_id AND child.archived_at IS NULL
    JOIN public.orgs o ON o.id = gl.org_id AND o.archived_at IS NULL
   WHERE gl.user_id = public.current_user_id()
     AND public.current_user_id() IS NOT NULL;
$$;

REVOKE ALL ON FUNCTION public.buxa_guardian_camps_v2() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_guardian_camps_v2() TO buxa_app;
