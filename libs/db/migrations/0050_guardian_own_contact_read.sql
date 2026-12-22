-- Lets a guardian read their own phone and email, so the contact form opens with what is saved (docs/specs/parent-portal.md).
--
-- The parent read policies cover children only, so a guardian cannot select their own people row. This is the read that matches
-- buxa_guardian_update_own_contact_v1 (0033): a SECURITY DEFINER function with the same checks, which takes no person id and returns
-- only the phone and email of the guardian's own person in the camp the session is set to. A login with no guardian link gets no row.
-- additive: no existing object is changed or removed.

CREATE FUNCTION public.buxa_guardian_own_contact_v1() RETURNS TABLE(phone text, email text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT me.phone, me.email
    FROM public.guardian_logins gl
    JOIN public.people me ON me.org_id = gl.org_id AND me.id = gl.person_id AND me.archived_at IS NULL
   WHERE gl.org_id = public.current_org()
     AND gl.user_id = public.current_user_id()
     AND public.current_user_id() IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM public.household_members g
        WHERE g.org_id = me.org_id AND g.person_id = me.id AND g.is_guardian
     );
$$;

REVOKE ALL ON FUNCTION public.buxa_guardian_own_contact_v1() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_guardian_own_contact_v1() TO buxa_app;
