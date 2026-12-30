-- Staff permissions (#604). Only admins and owners invite people to the camp, and only they change the person roles of someone
-- who can sign in: removing a role such as instructor or participant would widen what that login sees.

ALTER POLICY member_invites_staff ON public.member_invites
  USING (org_id = public.current_org() AND public.is_member(org_id) IN ('admin', 'owner'))
  WITH CHECK (org_id = public.current_org() AND public.is_member(org_id) IN ('admin', 'owner'));

-- A project invite also brings a login into the camp, so a board's creator alone no longer sends one.
CREATE OR REPLACE FUNCTION public.can_manage_project_invites(p_board uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.boards b
     WHERE b.id = p_board
       AND b.org_id = public.current_org()
       AND public.is_member(b.org_id) IN ('admin'::public.org_role, 'owner'::public.org_role)
  );
$$;

-- Whether a person can sign in: a camp login, or a family (guardian) login. A function, because not every member may read
-- guardian_logins.
CREATE FUNCTION public.buxa_person_has_login(p_org uuid, p_person uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT p_org = public.current_org() AND public.is_member(p_org) IS NOT NULL
     AND (EXISTS (SELECT 1 FROM public.people p WHERE p.org_id = p_org AND p.id = p_person AND p.user_id IS NOT NULL)
          OR EXISTS (SELECT 1 FROM public.guardian_logins g WHERE g.org_id = p_org AND g.person_id = p_person))
$$;
REVOKE ALL ON FUNCTION public.buxa_person_has_login(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_person_has_login(uuid, uuid) TO buxa_app;

-- Holds the request role only: accepting an invite (a SECURITY DEFINER function) and a person's cascade delete still write roles.
CREATE FUNCTION public.person_roles_login_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  v_row public.person_roles%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_row := OLD;
  ELSE
    v_row := NEW;
  END IF;
  IF current_user = 'buxa_app'
     AND coalesce(public.is_member(v_row.org_id) NOT IN ('admin', 'owner'), true)
     AND public.buxa_person_has_login(v_row.org_id, v_row.person_id) THEN
    RAISE EXCEPTION 'Only an admin or the owner can change the roles of a person who can sign in'
      USING ERRCODE = '42501', CONSTRAINT = 'person_roles_login';
  END IF;
  RETURN v_row;
END;
$$;
CREATE TRIGGER person_roles_login_guard BEFORE INSERT OR DELETE ON public.person_roles
  FOR EACH ROW EXECUTE FUNCTION public.person_roles_login_guard();
