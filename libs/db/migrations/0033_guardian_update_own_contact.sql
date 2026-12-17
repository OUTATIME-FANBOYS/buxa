-- Lets a guardian update their own phone and email, and nothing else (docs/phases/06-comms-extras.md; docs/specs/parent-portal.md).
--
-- The parent role has no UPDATE policy on people, and 0023 keeps parents read-only, so this is the one write a parent may make. It is a
-- SECURITY DEFINER function, the same pattern as the parent reads. It changes only the row of the guardian's own person, for the camp
-- the session is set to, and only when that person is a guardian in a household of an unarchived camp. A parent cannot name another
-- person: the function takes no person id.
-- additive: no existing object is changed or removed.

CREATE OR REPLACE FUNCTION public.buxa_guardian_update_own_contact_v1(p_phone text, p_email text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  v_person uuid;
BEGIN
  IF public.current_user_id() IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;

  SELECT gl.person_id INTO v_person
    FROM public.guardian_logins gl
    JOIN public.people me ON me.org_id = gl.org_id AND me.id = gl.person_id AND me.archived_at IS NULL
   WHERE gl.org_id = public.current_org()
     AND gl.user_id = public.current_user_id()
     AND EXISTS (
       SELECT 1 FROM public.household_members g
        WHERE g.org_id = me.org_id AND g.person_id = me.id AND g.is_guardian
     );

  IF v_person IS NULL THEN
    RAISE EXCEPTION 'not a guardian in this camp' USING ERRCODE = '42501';
  END IF;

  UPDATE public.people
     SET phone = p_phone, email = p_email
   WHERE org_id = public.current_org() AND id = v_person;
END;
$$;

REVOKE ALL ON FUNCTION public.buxa_guardian_update_own_contact_v1(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_guardian_update_own_contact_v1(text, text) TO buxa_app;
