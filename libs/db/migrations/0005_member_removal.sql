-- Removing a member from the camp. The org_members row stays, because history points at it (comment authors, completed
-- tasks, attendance), and removed_at marks it. A removed row is always an expired one, so is_member() and every policy that
-- already refuses an expired member refuses a removed one too. It is a viewer, so it never counts as an owner or admin.
ALTER TABLE public.org_members ADD COLUMN removed_at timestamp with time zone;
ALTER TABLE public.org_members ADD CONSTRAINT org_members_removed_has_no_access
  CHECK (removed_at IS NULL OR (role = 'viewer' AND expires_at IS NOT NULL AND expires_at <= removed_at));

CREATE FUNCTION public.buxa_remove_member(p_org_id uuid, p_user_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  v_actor org_role;
  v_current org_role;
  v_expiry timestamptz;
  v_email text;
  v_actor_id uuid := current_user_id();
BEGIN
  -- Lock the owners first, so two owners cannot remove each other at the same time.
  PERFORM 1 FROM org_members WHERE org_id = p_org_id AND role = 'owner' ORDER BY user_id FOR UPDATE;
  SELECT role INTO v_actor FROM org_members
   WHERE org_id = p_org_id AND user_id = v_actor_id AND (expires_at IS NULL OR expires_at > now());
  IF v_actor IS NULL OR v_actor NOT IN ('admin', 'owner') THEN
    RAISE EXCEPTION 'Only an admin or the owner can remove a person' USING ERRCODE = '42501';
  END IF;
  IF v_actor_id = p_user_id THEN
    RAISE EXCEPTION 'You cannot remove yourself' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM orgs WHERE id = p_org_id AND archived_at IS NOT NULL) THEN
    RAISE EXCEPTION 'This camp is archived' USING ERRCODE = '42501';
  END IF;

  SELECT role, expires_at INTO v_current, v_expiry FROM org_members
   WHERE org_id = p_org_id AND user_id = p_user_id AND removed_at IS NULL FOR UPDATE;
  IF v_current IS NULL THEN
    RAISE EXCEPTION 'Person not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_actor <> 'owner' AND v_current IN ('admin', 'owner') THEN
    RAISE EXCEPTION 'You can only remove people below your own access' USING ERRCODE = '42501';
  END IF;
  IF v_current = 'owner' AND NOT EXISTS (
       SELECT 1 FROM org_members
        WHERE org_id = p_org_id AND role = 'owner' AND user_id <> p_user_id AND expires_at IS NULL) THEN
    RAISE EXCEPTION 'A camp must keep an owner whose access does not end' USING ERRCODE = '22023';
  END IF;

  UPDATE org_members
     SET role = 'viewer', removed_at = now(), expires_at = LEAST(coalesce(expires_at, now()), now())
   WHERE org_id = p_org_id AND user_id = p_user_id;

  -- Project memberships, options, calendar feeds (they work without a sign-in) and invites still waiting.
  DELETE FROM project_members WHERE org_id = p_org_id AND person_id = p_user_id;
  DELETE FROM member_options WHERE org_id = p_org_id AND user_id = p_user_id;
  DELETE FROM member_calendar_tokens WHERE org_id = p_org_id AND user_id = p_user_id;
  DELETE FROM calendar_tokens WHERE org_id = p_org_id AND user_id = p_user_id;
  SELECT email INTO v_email FROM users WHERE id = p_user_id;
  DELETE FROM member_invites WHERE org_id = p_org_id AND email = lower(v_email) AND accepted_at IS NULL;
  UPDATE project_invites SET cancelled_at = now()
   WHERE org_id = p_org_id AND email = lower(v_email) AND accepted_at IS NULL AND cancelled_at IS NULL;
  -- Unfinished tasks go back to unassigned. Finished ones keep who did them.
  UPDATE tasks SET assignee_id = NULL, version = version + 1
   WHERE org_id = p_org_id AND assignee_id = p_user_id AND completed_at IS NULL AND deleted_at IS NULL;

  INSERT INTO audit_log (org_id, actor_id, action, entity, entity_id, data)
    VALUES (p_org_id, v_actor_id, 'member.remove', 'member', p_user_id::text,
            jsonb_build_object('role', v_current, 'expiresAt', v_expiry));
END;
$$;

REVOKE ALL ON FUNCTION public.buxa_remove_member(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_remove_member(uuid, uuid) TO buxa_app;

-- A removed person cannot be put on a project again. 23503 is what "not in this camp" already raises.
CREATE FUNCTION public.project_members_refuse_removed() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM org_members
              WHERE org_id = NEW.org_id AND user_id = NEW.person_id AND removed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'This person has been removed from the camp' USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER project_members_refuse_removed BEFORE INSERT ON public.project_members
  FOR EACH ROW EXECUTE FUNCTION public.project_members_refuse_removed();

-- An invite brings a removed person back as a new viewer, linked to the same person record.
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

  -- The person with the invited email (the oldest one not yet linked to a login), linked to this login. The membership row
  -- above exists first, which the composite foreign key needs. With none, the person is created.
  -- A person already linked to this login (someone who was removed and is coming back) comes first.
  SELECT p.id INTO v_person FROM people p
   WHERE p.org_id = v_invite.org_id
     AND (p.user_id = v_user OR (p.user_id IS NULL AND lower(btrim(p.email)) = v_invite.email))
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
      VALUES (v_invite.org_id, v_first, coalesce(nullif(btrim(v_last), ''), v_first), v_invite.email, v_invite.phone,
              v_invite.date_of_birth, v_user)
      RETURNING id INTO v_person;
  END IF;
  INSERT INTO person_roles (org_id, person_id, role) VALUES (v_invite.org_id, v_person, 'instructor')
    ON CONFLICT (person_id, role) DO NOTHING;

  UPDATE member_invites SET accepted_at = now(), accepted_by = v_user WHERE id = v_invite.id;
  INSERT INTO audit_log (org_id, actor_id, action, entity, entity_id, data)
    VALUES (v_invite.org_id, v_user, 'member.invite_accept', 'member', v_user::text,
            '{"role":"viewer","instructor":true}'::jsonb);

  RETURN QUERY SELECT o.id, o.name FROM orgs o WHERE o.id = v_invite.org_id;
END $$;

CREATE OR REPLACE FUNCTION public.buxa_accept_project_invite(p_hash bytea) RETURNS TABLE(accepted_org_id uuid, accepted_board_id uuid)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  v_user uuid := public.current_user_id();
  v_email text;
  v_invite public.project_invites%ROWTYPE;
  v_person_user uuid;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'This invite cannot be used.' USING ERRCODE = 'P0002', CONSTRAINT = 'invite_unusable';
  END IF;
  SELECT * INTO v_invite FROM public.project_invites i
   WHERE i.token_hash = p_hash AND i.accepted_at IS NULL AND i.cancelled_at IS NULL AND i.expires_at > now()
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This invite cannot be used.' USING ERRCODE = 'P0002', CONSTRAINT = 'invite_unusable';
  END IF;
  IF public.current_org() IS NOT NULL AND public.current_org() IS DISTINCT FROM v_invite.org_id THEN
    RAISE EXCEPTION 'This invite is for another camp.' USING ERRCODE = '42501', CONSTRAINT = 'invite_wrong_camp';
  END IF;
  SELECT u.email INTO v_email FROM public.users u WHERE u.id = v_user;
  IF v_email IS DISTINCT FROM v_invite.email THEN
    RAISE EXCEPTION 'This invite is for another email address.' USING ERRCODE = '42501', CONSTRAINT = 'invite_wrong_email';
  END IF;

  -- The person the invite is for must not belong to another login. A login that already has a different person in this camp is refused.
  SELECT p.user_id INTO v_person_user FROM public.people p WHERE p.org_id = v_invite.org_id AND p.id = v_invite.person_id;
  IF v_person_user IS NOT NULL AND v_person_user IS DISTINCT FROM v_user THEN
    RAISE EXCEPTION 'This invite cannot be used.' USING ERRCODE = 'P0002', CONSTRAINT = 'invite_unusable';
  END IF;
  IF EXISTS (SELECT 1 FROM public.people p
              WHERE p.org_id = v_invite.org_id AND p.user_id = v_user AND p.id <> v_invite.person_id) THEN
    RAISE EXCEPTION 'You are already linked to another person in this camp.' USING ERRCODE = '22023', CONSTRAINT = 'invite_already_linked';
  END IF;

  -- Camp membership first: project_members needs the org_members row. An existing member keeps their role.
  INSERT INTO public.org_members (org_id, user_id, role) VALUES (v_invite.org_id, v_user, 'viewer')
    ON CONFLICT (org_id, user_id) DO UPDATE SET removed_at = NULL, expires_at = NULL
      WHERE org_members.removed_at IS NOT NULL;

  UPDATE public.people SET user_id = v_user
   WHERE org_id = v_invite.org_id AND id = v_invite.person_id AND user_id IS NULL;

  INSERT INTO public.project_members (org_id, board_id, person_id, role, added_by)
    VALUES (v_invite.org_id, v_invite.board_id, v_user, 'member', v_invite.created_by)
    ON CONFLICT (board_id, person_id) DO NOTHING;

  UPDATE public.project_invites SET accepted_at = now(), accepted_by = v_user WHERE id = v_invite.id;
  INSERT INTO public.audit_log (org_id, actor_id, action, entity, entity_id, data)
    VALUES (v_invite.org_id, v_user, 'project.invite_accept', 'board', v_invite.board_id::text, '{}'::jsonb);

  RETURN QUERY SELECT v_invite.org_id, v_invite.board_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.buxa_invite_for_accept(p_hash bytea) RETURNS TABLE(org_id uuid, org_name text, invite_name text, invite_phone text, email_matches boolean, already_member boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT i.org_id,
         o.name,
         i.name,
         i.phone,
         (u.email = i.email),
         EXISTS (SELECT 1 FROM org_members m WHERE m.org_id = i.org_id AND m.user_id = current_user_id() AND m.removed_at IS NULL)
    FROM member_invites i
    JOIN orgs o ON o.id = i.org_id AND o.archived_at IS NULL
    LEFT JOIN users u ON u.id = current_user_id()
   WHERE i.token_hash = p_hash AND i.accepted_at IS NULL AND i.expires_at > now();
$$;

-- A removed person no longer sees the camp among the archived ones.
CREATE OR REPLACE FUNCTION public.buxa_archived_camps_of() RETURNS TABLE(camp_id uuid, camp_name text, camp_archived_at timestamp with time zone, camp_role public.org_role)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT o.id, o.name, o.archived_at, m.role
    FROM org_members m JOIN orgs o ON o.id = m.org_id
   WHERE m.user_id = current_user_id() AND o.archived_at IS NOT NULL AND m.removed_at IS NULL
   ORDER BY o.name;
$$;

-- The scheduled jobs act as one member of the camp, so it must be one who can still get in.
CREATE OR REPLACE FUNCTION public.buxa_orgs_with_expired_holds() RETURNS TABLE(org_id uuid, user_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT e.org_id, (SELECT m.user_id FROM org_members m WHERE m.org_id = e.org_id AND (m.expires_at IS NULL OR m.expires_at > now()) ORDER BY m.created_at, m.user_id LIMIT 1)
    FROM (SELECT DISTINCT h.org_id FROM seat_holds h WHERE h.released_at IS NULL AND h.expires_at <= now()) e
   ORDER BY e.org_id
$$;

CREATE OR REPLACE FUNCTION public.buxa_camps_with_open_camper_visits() RETURNS TABLE(org_id uuid, user_id uuid, timezone text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT c.org_id,
         (SELECT m.user_id FROM org_members m WHERE m.org_id = c.org_id AND (m.expires_at IS NULL OR m.expires_at > now()) ORDER BY m.created_at, m.user_id LIMIT 1),
         o.timezone
    FROM (SELECT DISTINCT v.org_id
            FROM check_ins v
            JOIN person_roles r ON r.org_id = v.org_id AND r.person_id = v.person_id
           WHERE v.checked_out_at IS NULL AND r.role = 'camper') c
    JOIN orgs o ON o.id = c.org_id
   ORDER BY c.org_id
$$;
