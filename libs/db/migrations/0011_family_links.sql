-- Who is a person, and who is a child's guardian, comes from explicit links: people.user_id, guardian_logins and household
-- membership. Matching email text alone links nobody. Anything that creates or widens a guardian's view needs an admin or owner.

-- ----- One definition of a child ---------------------------------------------------------------------------------------------
-- Under 18. NULL when the date of birth is unknown: callers that show data treat that as not a child, callers that protect a
-- record treat it as one.
CREATE FUNCTION public.buxa_is_minor(p_dob date) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog'
    AS $$ SELECT p_dob > (current_date - interval '18 years')::date $$;
GRANT EXECUTE ON FUNCTION public.buxa_is_minor(date) TO buxa_app;

-- The people the signed-in login is linked to in one camp: its member link and its family sign-in.
CREATE FUNCTION public.buxa_my_person_ids(p_org uuid) RETURNS uuid[]
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT COALESCE(array_agg(p.id), '{}')
    FROM public.people p
   WHERE p.org_id = p_org AND p.archived_at IS NULL AND public.current_user_id() IS NOT NULL
     AND (p.user_id = public.current_user_id()
          OR EXISTS (SELECT 1 FROM public.guardian_logins gl
                      WHERE gl.org_id = p.org_id AND gl.person_id = p.id AND gl.user_id = public.current_user_id()))
$$;
REVOKE ALL ON FUNCTION public.buxa_my_person_ids(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_my_person_ids(uuid) TO buxa_app;

-- ----- A guardian sees children only -----------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guardian_can_see_person(p_person uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.guardian_logins gl
      JOIN public.people me
        ON me.org_id = gl.org_id AND me.id = gl.person_id AND me.archived_at IS NULL
      JOIN public.household_members g
        ON g.org_id = me.org_id AND g.person_id = me.id AND g.is_guardian
      JOIN public.household_members c
        ON c.org_id = g.org_id AND c.household_id = g.household_id AND NOT c.is_guardian AND c.person_id = p_person
      JOIN public.people child
        ON child.org_id = c.org_id AND child.id = c.person_id AND child.archived_at IS NULL
           AND public.buxa_is_minor(child.date_of_birth)
     WHERE gl.org_id = public.current_org()
       AND gl.user_id = public.current_user_id()
       AND public.current_user_id() IS NOT NULL
  );
$$;

CREATE OR REPLACE FUNCTION public.buxa_guardian_child_ids() RETURNS uuid[]
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT COALESCE(array_agg(DISTINCT c.person_id), '{}')
    FROM public.guardian_logins gl
    JOIN public.people me ON me.org_id = gl.org_id AND me.id = gl.person_id AND me.archived_at IS NULL
    JOIN public.household_members g ON g.org_id = me.org_id AND g.person_id = me.id AND g.is_guardian
    JOIN public.household_members c ON c.org_id = g.org_id AND c.household_id = g.household_id AND NOT c.is_guardian
    JOIN public.people child ON child.org_id = c.org_id AND child.id = c.person_id AND child.archived_at IS NULL
                            AND public.buxa_is_minor(child.date_of_birth)
   WHERE gl.org_id = public.current_org() AND gl.user_id = public.current_user_id() AND public.current_user_id() IS NOT NULL
$$;

CREATE OR REPLACE FUNCTION public.buxa_guardian_camps_v2() RETURNS TABLE(org_id uuid, org_name text, org_timezone text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT DISTINCT o.id, o.name, o.timezone
    FROM public.guardian_logins gl
    JOIN public.people me ON me.org_id = gl.org_id AND me.id = gl.person_id AND me.archived_at IS NULL
    JOIN public.household_members g ON g.org_id = me.org_id AND g.person_id = me.id AND g.is_guardian
    JOIN public.household_members c ON c.org_id = g.org_id AND c.household_id = g.household_id AND NOT c.is_guardian
    JOIN public.people child ON child.org_id = c.org_id AND child.id = c.person_id AND child.archived_at IS NULL
                            AND public.buxa_is_minor(child.date_of_birth)
    JOIN public.orgs o ON o.id = gl.org_id AND o.archived_at IS NULL
   WHERE gl.user_id = public.current_user_id()
     AND public.current_user_id() IS NOT NULL;
$$;

-- A badge: admins and owners for anyone; otherwise the signed-in person's own, or a child of a household they guard.
CREATE OR REPLACE FUNCTION public.buxa_reveal_badge(p_org_id uuid, p_person_id uuid) RETURNS TABLE(credential_id uuid, sealed_ciphertext bytea, sealed_iv bytea, sealed_auth_tag bytea)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT c.id, c.token_ciphertext, c.token_iv, c.token_auth_tag
    FROM credentials c
   WHERE c.org_id = p_org_id AND c.person_id = p_person_id AND c.revoked_at IS NULL
     AND is_member(p_org_id) IS NOT NULL
     AND (
       is_member(p_org_id) IN ('admin', 'owner')
       OR p_person_id = ANY (buxa_my_person_ids(p_org_id))
       OR EXISTS (
         SELECT 1 FROM household_members hg
           JOIN household_members hc ON hc.org_id = hg.org_id AND hc.household_id = hg.household_id
                                    AND hc.person_id = p_person_id AND NOT hc.is_guardian
           JOIN people child ON child.org_id = hc.org_id AND child.id = hc.person_id AND buxa_is_minor(child.date_of_birth)
          WHERE hg.org_id = p_org_id AND hg.is_guardian AND hg.person_id = ANY (buxa_my_person_ids(p_org_id)))
     );
$$;

-- ----- Family sign-in link: only for the guardian's own email address, and removable --------------------------------------------
CREATE OR REPLACE FUNCTION public.buxa_accept_guardian_link_v1(p_hash bytea) RETURNS TABLE(camp_id uuid, guardian_person_id uuid)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  v_user uuid := public.current_user_id();
  v_invite public.guardian_link_invites%ROWTYPE;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Sign in before you open this link' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_invite FROM public.guardian_link_invites WHERE token_hash = p_hash FOR UPDATE;
  IF NOT FOUND OR v_invite.accepted_at IS NOT NULL OR v_invite.cancelled_at IS NOT NULL OR v_invite.expires_at <= now() THEN
    RAISE EXCEPTION 'This link is no longer valid' USING ERRCODE = 'P0002';
  END IF;

  -- The household may have changed since the link was made: the person must still be a guardian with a child, in an open camp.
  IF NOT EXISTS (
    SELECT 1
      FROM public.people me
      JOIN public.orgs o ON o.id = me.org_id AND o.archived_at IS NULL
      JOIN public.household_members g ON g.org_id = me.org_id AND g.person_id = me.id AND g.is_guardian
      JOIN public.household_members c ON c.org_id = g.org_id AND c.household_id = g.household_id AND NOT c.is_guardian
      JOIN public.people child ON child.org_id = c.org_id AND child.id = c.person_id AND child.archived_at IS NULL
                              AND public.buxa_is_minor(child.date_of_birth)
     WHERE me.org_id = v_invite.org_id AND me.id = v_invite.person_id AND me.archived_at IS NULL
  ) THEN
    RAISE EXCEPTION 'This link is no longer valid' USING ERRCODE = 'P0002';
  END IF;

  -- The link alone is not enough: the signed-in account's address must be the guardian's address on file.
  IF NOT EXISTS (
    SELECT 1 FROM public.people me JOIN public.users u ON u.id = v_user
     WHERE me.org_id = v_invite.org_id AND me.id = v_invite.person_id AND lower(btrim(me.email)) = lower(btrim(u.email))
  ) THEN
    RAISE EXCEPTION 'This link is for another email address' USING ERRCODE = '42501', CONSTRAINT = 'guardian_link_wrong_email';
  END IF;

  -- One login guards from one person per camp, and one person has one login per camp.
  IF EXISTS (
    SELECT 1 FROM public.guardian_logins gl
     WHERE gl.org_id = v_invite.org_id
       AND ((gl.person_id = v_invite.person_id AND gl.user_id <> v_user)
         OR (gl.user_id = v_user AND gl.person_id <> v_invite.person_id))
  ) THEN
    RAISE EXCEPTION 'This person or login is already linked in this camp' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.guardian_logins (org_id, user_id, person_id)
  VALUES (v_invite.org_id, v_user, v_invite.person_id)
  ON CONFLICT (org_id, user_id) DO NOTHING;

  UPDATE public.guardian_link_invites g
     SET accepted_at = now(), accepted_by = v_user
   WHERE g.id = v_invite.id;

  INSERT INTO public.audit_log (org_id, actor_id, action, entity, entity_id, data)
  VALUES (v_invite.org_id, v_user, 'guardian.link_accept', 'guardian_link_invite', v_invite.id::text,
          jsonb_build_object('personId', v_invite.person_id));

  RETURN QUERY SELECT v_invite.org_id, v_invite.person_id;
END;
$$;

-- What the confirmation page shows before anything is written: the camp, and whether this account may use the link.
CREATE FUNCTION public.buxa_preview_guardian_link_v1(p_hash bytea) RETURNS TABLE(camp_name text, email_matches boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT o.name, COALESCE(lower(btrim(p.email)) = lower(btrim(u.email)), false)
    FROM public.guardian_link_invites i
    JOIN public.orgs o ON o.id = i.org_id AND o.archived_at IS NULL
    JOIN public.people p ON p.org_id = i.org_id AND p.id = i.person_id AND p.archived_at IS NULL
    JOIN public.users u ON u.id = public.current_user_id()
   WHERE i.token_hash = p_hash AND i.accepted_at IS NULL AND i.cancelled_at IS NULL AND i.expires_at > now()
$$;
REVOKE ALL ON FUNCTION public.buxa_preview_guardian_link_v1(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_preview_guardian_link_v1(bytea) TO buxa_app;

-- Removes a person's family sign-in at once, and cancels any link still waiting. Admins and owners only.
CREATE FUNCTION public.buxa_unlink_guardian_login_v1(p_person uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  v_org uuid := public.current_org();
BEGIN
  IF v_org IS NULL OR COALESCE(public.is_member(v_org) NOT IN ('admin', 'owner'), true) THEN
    RAISE EXCEPTION 'Only an admin or the owner can remove a family sign-in' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.guardian_logins WHERE org_id = v_org AND person_id = p_person;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  UPDATE public.guardian_link_invites SET cancelled_at = now()
   WHERE org_id = v_org AND person_id = p_person AND accepted_at IS NULL AND cancelled_at IS NULL;

  INSERT INTO public.audit_log (org_id, actor_id, action, entity, entity_id, data)
  VALUES (v_org, public.current_user_id(), 'guardian.unlink', 'person', p_person::text, '{}'::jsonb);
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.buxa_unlink_guardian_login_v1(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_unlink_guardian_login_v1(uuid) TO buxa_app;

-- ----- A parent's own email: only the address they signed in with ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.buxa_guardian_update_own_contact_v1(p_phone text, p_email text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  v_person uuid;
  v_old text;
BEGIN
  IF public.current_user_id() IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;

  SELECT gl.person_id, me.email INTO v_person, v_old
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

  IF p_email IS NOT NULL
     AND lower(btrim(p_email)) IS DISTINCT FROM lower(btrim(v_old))
     AND NOT EXISTS (SELECT 1 FROM public.users u
                      WHERE u.id = public.current_user_id() AND lower(btrim(u.email)) = lower(btrim(p_email))) THEN
    RAISE EXCEPTION 'This address cannot be confirmed' USING ERRCODE = '22023', CONSTRAINT = 'guardian_email_unverified';
  END IF;

  BEGIN
    UPDATE public.people
       SET phone = p_phone, email = lower(btrim(p_email))
     WHERE org_id = public.current_org() AND id = v_person;
  EXCEPTION WHEN unique_violation THEN
    -- The same answer as above, so the reply does not say whether an address is on file.
    RAISE EXCEPTION 'This address cannot be confirmed' USING ERRCODE = '22023', CONSTRAINT = 'guardian_email_unverified';
  END;

  INSERT INTO public.audit_log (org_id, actor_id, action, entity, entity_id, data)
  VALUES (public.current_org(), public.current_user_id(), 'guardian.contact_update', 'person', v_person::text,
          jsonb_build_object('emailChanged', lower(btrim(p_email)) IS DISTINCT FROM lower(btrim(v_old))));
END;
$$;

-- ----- Accepting a member invite never links a child's record ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.buxa_accept_invite(p_hash bytea) RETURNS TABLE(org_id uuid, org_name text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  v_user uuid := current_user_id();
  v_email text;
  v_invite member_invites%ROWTYPE;
  v_person uuid;
  v_first text;
  v_last text;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'This invite cannot be used.' USING ERRCODE = 'P0002', CONSTRAINT = 'invite_unusable';
  END IF;
  SELECT * INTO v_invite FROM member_invites
   WHERE token_hash = p_hash AND accepted_at IS NULL AND expires_at > now()
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This invite cannot be used.' USING ERRCODE = 'P0002', CONSTRAINT = 'invite_unusable';
  END IF;
  SELECT u.email, u.first_name, u.last_name INTO v_email, v_first, v_last FROM users u WHERE u.id = v_user;
  IF v_email IS DISTINCT FROM v_invite.email THEN
    RAISE EXCEPTION 'This invite is for another email address.' USING ERRCODE = '42501', CONSTRAINT = 'invite_wrong_email';
  END IF;
  IF EXISTS (SELECT 1 FROM org_members m WHERE m.org_id = v_invite.org_id AND m.user_id = v_user AND m.removed_at IS NULL) THEN
    RAISE EXCEPTION 'You are already in this camp.' USING ERRCODE = '22023', CONSTRAINT = 'invite_already_member';
  END IF;

  INSERT INTO org_members (org_id, user_id, role) VALUES (v_invite.org_id, v_user, 'viewer')
    ON CONFLICT ON CONSTRAINT org_members_pkey DO UPDATE SET removed_at = NULL, expires_at = NULL;

  -- A person already linked to this login (someone who was removed and is coming back), else the adult with the invited
  -- address. A child's record is never linked: families often put a parent's address on a child.
  SELECT p.id INTO v_person FROM people p
   WHERE p.org_id = v_invite.org_id
     AND (p.user_id = v_user
          OR (p.user_id IS NULL AND lower(btrim(p.email)) = v_invite.email AND NOT buxa_is_minor(p.date_of_birth)))
   ORDER BY (p.user_id IS NULL), p.created_at, p.id
   LIMIT 1;
  IF v_person IS NOT NULL THEN
    UPDATE people p SET user_id = v_user WHERE p.org_id = v_invite.org_id AND p.id = v_person;
  ELSE
    -- A new person needs a phone and a date of birth (0074). An invite without them cannot create one: it is refused, and the
    -- transaction (the membership row above included) rolls back.
    IF v_invite.phone IS NULL OR v_invite.date_of_birth IS NULL THEN
      RAISE EXCEPTION 'This invite is missing details. Ask for a new invite.' USING ERRCODE = 'P0002', CONSTRAINT = 'invite_unusable';
    END IF;
    INSERT INTO people (org_id, given_name, family_name, email, phone, date_of_birth, user_id)
      VALUES (v_invite.org_id, v_first, coalesce(nullif(btrim(v_last), ''), v_first),
              -- An address is one record's in a camp: when a record not linked above holds it, the new one has none.
              CASE WHEN EXISTS (SELECT 1 FROM people x WHERE x.org_id = v_invite.org_id AND lower(btrim(x.email)) = v_invite.email)
                   THEN NULL ELSE v_invite.email END,
              v_invite.phone, v_invite.date_of_birth, v_user)
      RETURNING id INTO v_person;
  END IF;
  INSERT INTO person_roles (org_id, person_id, role) VALUES (v_invite.org_id, v_person, 'instructor')
    ON CONFLICT ON CONSTRAINT person_roles_pkey DO NOTHING;

  UPDATE member_invites SET accepted_at = now(), accepted_by = v_user WHERE id = v_invite.id;
  INSERT INTO audit_log (org_id, actor_id, action, entity, entity_id, data)
    VALUES (v_invite.org_id, v_user, 'member.invite_accept', 'member', v_user::text,
            '{"role":"viewer","instructor":true}'::jsonb);

  RETURN QUERY SELECT o.id, o.name FROM orgs o WHERE o.id = v_invite.org_id;
END $$;

-- Linking a login to a child's or a guardian's record hands over their family's data, so whatever path asks for it, the
-- login's address must be the one on the record.
CREATE FUNCTION public.people_login_link_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF NEW.user_id IS NULL OR public.current_user_id() IS NULL OR (TG_OP = 'UPDATE' AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id) THEN
    RETURN NEW;
  END IF;
  IF (COALESCE(public.buxa_is_minor(NEW.date_of_birth), true)
      OR EXISTS (SELECT 1 FROM public.household_members g WHERE g.org_id = NEW.org_id AND g.person_id = NEW.id AND g.is_guardian))
     AND NOT EXISTS (SELECT 1 FROM public.users u
                      WHERE u.id = NEW.user_id AND lower(btrim(u.email)) = lower(btrim(NEW.email))) THEN
    RAISE EXCEPTION 'This invite cannot be used.' USING ERRCODE = 'P0002', CONSTRAINT = 'invite_unusable';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.people_login_link_guard() FROM PUBLIC;
CREATE TRIGGER people_login_link_guard BEFORE INSERT OR UPDATE OF user_id ON public.people
  FOR EACH ROW EXECUTE FUNCTION public.people_login_link_guard();

-- ----- What creates or widens a guardian's view needs an admin or owner -------------------------------------------------------
-- The one place for the database's answer to "who may"; the app's is the people:widen_family_access action.
CREATE FUNCTION public.buxa_may_widen_family_access(p_org uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public'
    AS $$ SELECT COALESCE(public.is_member(p_org) IN ('admin', 'owner'), false) $$;
GRANT EXECUTE ON FUNCTION public.buxa_may_widen_family_access(uuid) TO buxa_app;

-- A household whose guardian (other than p_except) can see its children: by a login, or by the email a check-in code goes to.
CREATE FUNCTION public.buxa_household_has_linked_guardian(p_org uuid, p_household uuid, p_except uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT p_org = public.current_org() AND public.is_member(p_org) IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.household_members g
      JOIN public.people p ON p.org_id = g.org_id AND p.id = g.person_id AND p.archived_at IS NULL
     WHERE g.org_id = p_org AND g.household_id = p_household AND g.is_guardian AND g.person_id <> p_except
       AND (p.user_id IS NOT NULL OR p.email IS NOT NULL
            OR EXISTS (SELECT 1 FROM public.guardian_logins gl WHERE gl.org_id = p.org_id AND gl.person_id = p.id)))
$$;
REVOKE ALL ON FUNCTION public.buxa_household_has_linked_guardian(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_household_has_linked_guardian(uuid, uuid, uuid) TO buxa_app;

-- Holds the request role only: the definer functions above make their own checks.
CREATE FUNCTION public.household_members_family_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  v_joins boolean;
BEGIN
  IF current_user <> 'buxa_app' OR public.buxa_may_widen_family_access(NEW.org_id) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    -- An upsert of an existing row is judged as the update it becomes.
    IF EXISTS (SELECT 1 FROM public.household_members m
                WHERE m.household_id = NEW.household_id AND m.person_id = NEW.person_id) THEN
      RETURN NEW;
    END IF;
    v_joins := true;
  ELSE
    v_joins := NEW.household_id <> OLD.household_id OR NEW.person_id <> OLD.person_id;
  END IF;

  IF NEW.is_guardian THEN
    IF v_joins OR NOT OLD.is_guardian THEN
      RAISE EXCEPTION 'Only an admin or the owner can add a parent or guardian'
        USING ERRCODE = '42501', CONSTRAINT = 'family_access_needs_admin';
    END IF;
  ELSIF (v_joins OR OLD.is_guardian)
     AND COALESCE((SELECT public.buxa_is_minor(p.date_of_birth) FROM public.people p
                    WHERE p.org_id = NEW.org_id AND p.id = NEW.person_id), true)
     AND public.buxa_household_has_linked_guardian(NEW.org_id, NEW.household_id, NEW.person_id) THEN
    RAISE EXCEPTION 'Only an admin or the owner can add a child to this household'
      USING ERRCODE = '42501', CONSTRAINT = 'family_access_needs_admin';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER household_members_family_guard BEFORE INSERT OR UPDATE ON public.household_members
  FOR EACH ROW EXECUTE FUNCTION public.household_members_family_guard();

CREATE FUNCTION public.people_family_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF current_user <> 'buxa_app' THEN
    RETURN NEW;
  END IF;
  -- The request role never writes a login link itself: only accepting an invite does.
  IF NEW.user_id IS DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.user_id END) THEN
    RAISE EXCEPTION 'A login is linked by accepting an invite' USING ERRCODE = '42501', CONSTRAINT = 'people_login_link';
  END IF;
  IF TG_OP = 'INSERT' OR public.buxa_may_widen_family_access(NEW.org_id) THEN
    RETURN NEW;
  END IF;

  IF lower(btrim(NEW.email)) IS DISTINCT FROM lower(btrim(OLD.email))
     AND (COALESCE(public.buxa_is_minor(OLD.date_of_birth), true)
          OR EXISTS (SELECT 1 FROM public.person_roles r WHERE r.org_id = OLD.org_id AND r.person_id = OLD.id AND r.role = 'camper')
          OR EXISTS (SELECT 1 FROM public.household_members g
                      WHERE g.org_id = OLD.org_id AND g.person_id = OLD.id AND g.is_guardian)) THEN
    RAISE EXCEPTION 'Only an admin or the owner can change the email of a child or a guardian'
      USING ERRCODE = '42501', CONSTRAINT = 'family_access_needs_admin';
  END IF;
  -- Turning an adult into a child, or bringing an archived person back, would show them to a household's guardians.
  IF (public.buxa_is_minor(NEW.date_of_birth) AND NOT public.buxa_is_minor(OLD.date_of_birth)
      OR OLD.archived_at IS NOT NULL AND NEW.archived_at IS NULL)
     AND EXISTS (SELECT 1 FROM public.household_members m
                  WHERE m.org_id = OLD.org_id AND m.person_id = OLD.id AND NOT m.is_guardian
                    AND public.buxa_household_has_linked_guardian(m.org_id, m.household_id, m.person_id)) THEN
    RAISE EXCEPTION 'Only an admin or the owner can make this change'
      USING ERRCODE = '42501', CONSTRAINT = 'family_access_needs_admin';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER people_family_guard BEFORE INSERT OR UPDATE ON public.people
  FOR EACH ROW EXECUTE FUNCTION public.people_family_guard();
