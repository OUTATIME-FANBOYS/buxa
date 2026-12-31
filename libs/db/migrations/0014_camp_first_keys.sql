-- Camp-first keys (issue 502): the four tenant link tables that were keyed on their links alone are now keyed with org_id first.
-- The rows stay as they are: each old key already makes the new one unique, so no existing row can be refused.
--
-- The dropped indexes are exact prefixes of the new primary keys. The old primary keys are inferred by name only inside two
-- functions, which are replaced below in the same transaction; no application code names them in ON CONFLICT.
-- drop-approved: v0.6.0 (no release's application code depends on these constraints or indexes)

ALTER TABLE public.person_roles
  DROP CONSTRAINT person_roles_pkey,
  ADD CONSTRAINT person_roles_pkey PRIMARY KEY (org_id, person_id, role);
DROP INDEX public.person_roles_org_id_person_id_fk_idx;

ALTER TABLE public.session_instructors
  DROP CONSTRAINT session_instructors_pkey,
  ADD CONSTRAINT session_instructors_pkey PRIMARY KEY (org_id, class_meeting_id, person_id);
DROP INDEX public.session_instructors_org_id_session_id_fk_idx;

ALTER TABLE public.project_members
  DROP CONSTRAINT project_members_pkey,
  ADD CONSTRAINT project_members_pkey PRIMARY KEY (org_id, board_id, person_id);
DROP INDEX public.project_members_org_id_board_id_fk_idx;

ALTER TABLE public.registration_sessions
  DROP CONSTRAINT registration_sessions_pkey,
  ADD CONSTRAINT registration_sessions_pkey PRIMARY KEY (org_id, registration_id, session_id);
DROP INDEX public.registration_sessions_org_id_registration_id_fk_idx;

-- The two functions below are copied from 0005. The only change in each is the ON CONFLICT target, which must match a key.
-- buxa_accept_invite returns a column called org_id, so it names the constraint: a column list there would be ambiguous.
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
    ON CONFLICT ON CONSTRAINT person_roles_pkey DO NOTHING;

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
    ON CONFLICT (org_id, board_id, person_id) DO NOTHING;

  UPDATE public.project_invites SET accepted_at = now(), accepted_by = v_user WHERE id = v_invite.id;
  INSERT INTO public.audit_log (org_id, actor_id, action, entity, entity_id, data)
    VALUES (v_invite.org_id, v_user, 'project.invite_accept', 'board', v_invite.board_id::text, '{}'::jsonb);

  RETURN QUERY SELECT v_invite.org_id, v_invite.board_id;
END;
$$;
