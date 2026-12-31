-- Everything Phase 7 added to the schema, in one file. It is the migrations 0003 to 0016 joined in their original order; the
-- heading above each part is the file it came from. A database that already recorded any of those files must not run this one
-- (docs/deploy.md).

-- ===== 0003_no_teacher_access.sql =====

-- "Teacher" is no longer an access level (docs/ROLES.md): a teacher is a viewer whose person holds the instructor role. The
-- baseline kept the old enum value, so a login could still carry it, and the app has no label or permission for it.
INSERT INTO public.person_roles (org_id, person_id, role)
SELECT p.org_id, p.id, 'instructor'
  FROM public.org_members m
  JOIN public.people p ON p.org_id = m.org_id AND p.user_id = m.user_id
 WHERE m.role = 'teacher'
   AND NOT EXISTS (SELECT 1 FROM public.person_roles r
                    WHERE r.org_id = p.org_id AND r.person_id = p.id AND r.role = 'instructor');

UPDATE public.org_members SET role = 'viewer' WHERE role = 'teacher';

ALTER TABLE public.org_members ADD CONSTRAINT org_members_role_check CHECK (role <> 'teacher'::public.org_role);

-- ===== 0004_guardian_link_rules.sql =====

-- Family sign-in links (#642). Staff can now create them, so the database tightens who may write them, and accepting one checks
-- that the person may still open the family portal and records the acceptance in the audit log.

-- Only admins and owners create and cancel links: a link opens a household's children's records. Nothing in the running release
-- writes this table, so narrowing the policy breaks no old code.
ALTER POLICY guardian_link_invites_staff ON public.guardian_link_invites
  USING (org_id = public.current_org() AND public.is_member(org_id) IN ('admin', 'owner'))
  WITH CHECK (org_id = public.current_org() AND public.is_member(org_id) IN ('admin', 'owner'));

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
     WHERE me.org_id = v_invite.org_id AND me.id = v_invite.person_id AND me.archived_at IS NULL
  ) THEN
    RAISE EXCEPTION 'This link is no longer valid' USING ERRCODE = 'P0002';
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

-- ===== 0005_member_removal.sql =====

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

-- ===== 0006_instructor_double_booking.sql =====

-- One instructor cannot teach two classes at once (#453). The rule is here, not in the app, so every write path (create, edit,
-- series, restore, import, Ask Buxa) meets it, including two writes made at the same moment. It runs only when an instructor is
-- added to a class, or a class moves to other times or is restored, so clashes saved earlier do not block other edits.
-- Back-to-back classes do not overlap ([start, end)), and a cancelled day takes no time.
CREATE FUNCTION public.buxa_refuse_instructor_overlap(p_org_id uuid, p_meeting_id uuid, p_person_id uuid) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  mine public.class_meetings;
  clash record;
BEGIN
  -- Writes for one instructor run one after the other, so two cannot both pass the check.
  PERFORM pg_advisory_xact_lock(hashtextextended('instructor:' || p_org_id::text || ':' || p_person_id::text, 0));
  SELECT * INTO mine FROM public.class_meetings WHERE org_id = p_org_id AND id = p_meeting_id FOR SHARE;
  IF mine.status IS DISTINCT FROM 'active' THEN
    RETURN;
  END IF;

  SELECT theirs.name, theirs.starts_at AT TIME ZONE o.timezone AS starts_local, theirs.ends_at AT TIME ZONE o.timezone AS ends_local,
         mine.starts_at AT TIME ZONE o.timezone AS mine_local, p.given_name || ' ' || p.family_name AS instructor
    INTO clash
    FROM public.session_instructors si
    JOIN public.class_meetings theirs ON theirs.org_id = si.org_id AND theirs.id = si.class_meeting_id
    JOIN public.orgs o ON o.id = si.org_id
    JOIN public.people p ON p.org_id = si.org_id AND p.id = si.person_id
   WHERE si.org_id = p_org_id
     AND si.person_id = p_person_id
     AND theirs.id <> p_meeting_id
     AND theirs.status = 'active'
     AND tstzrange(mine.starts_at, mine.ends_at) && tstzrange(theirs.starts_at, theirs.ends_at)
   ORDER BY theirs.starts_at
   LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION '% on % clashes with % (%-%): % teaches both. An instructor cannot teach two classes at once. Choose other times or another instructor; nothing was saved.',
      mine.name, to_char(clash.mine_local, 'YYYY-MM-DD'), clash.name, to_char(clash.starts_local, 'Dy FMDD Mon, HH24:MI'),
      to_char(clash.ends_local, 'HH24:MI'), clash.instructor
      USING ERRCODE = 'exclusion_violation', CONSTRAINT = 'instructor_overlap';
  END IF;
END $$;

CREATE FUNCTION public.session_instructors_refuse_overlap() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  PERFORM public.buxa_refuse_instructor_overlap(NEW.org_id, NEW.class_meeting_id, NEW.person_id);
  RETURN NULL;
END $$;

CREATE TRIGGER session_instructors_overlap AFTER INSERT ON public.session_instructors
    FOR EACH ROW EXECUTE FUNCTION public.session_instructors_refuse_overlap();

CREATE FUNCTION public.class_meetings_refuse_instructor_overlap() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  PERFORM public.buxa_refuse_instructor_overlap(NEW.org_id, NEW.id, si.person_id)
     FROM public.session_instructors si
    WHERE si.org_id = NEW.org_id AND si.class_meeting_id = NEW.id
    ORDER BY si.person_id;
  RETURN NULL;
END $$;

CREATE TRIGGER class_meetings_instructor_overlap AFTER UPDATE OF starts_at, ends_at, status ON public.class_meetings
    FOR EACH ROW
    WHEN (NEW.status = 'active' AND (OLD.status <> 'active' OR OLD.starts_at <> NEW.starts_at OR OLD.ends_at <> NEW.ends_at))
    EXECUTE FUNCTION public.class_meetings_refuse_instructor_overlap();

-- Saving a class used to delete and re-add every instructor. It now changes only what differs, so an instructor who stays is
-- not checked again.
CREATE OR REPLACE FUNCTION public.buxa_replace_class_instructors_v2(p_org_id uuid, p_class_id uuid, p_person_ids uuid[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF is_member(p_org_id) IS NULL OR is_member(p_org_id) NOT IN ('staff', 'admin', 'owner') THEN
    RAISE EXCEPTION 'Not allowed to manage classes' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM class_meetings WHERE id = p_class_id AND org_id = p_org_id) THEN
    RAISE EXCEPTION 'Class not found' USING ERRCODE = 'P0002';
  END IF;
  IF (SELECT count(*) FROM people WHERE org_id = p_org_id AND id = ANY (p_person_ids)) <> cardinality(p_person_ids) THEN
    RAISE EXCEPTION 'Instructor not found' USING ERRCODE = 'P0002';
  END IF;
  DELETE FROM session_instructors
   WHERE class_meeting_id = p_class_id AND org_id = p_org_id AND person_id <> ALL (p_person_ids);
  INSERT INTO session_instructors (org_id, class_meeting_id, person_id)
    SELECT p_org_id, p_class_id, unnest(p_person_ids)
    ON CONFLICT DO NOTHING;
END $$;

-- ===== 0007_instructor_access_window.sql =====

-- Instructor access window (#551). An instructor's own dates on a class (the series). Outside them the class is not theirs: the
-- app drops it from the teacher's classes, and the policies below hide its roster and children. A missing date means no limit on
-- that side, and a class with no row is unchanged. The dates are kept apart from session_instructors, which holds one row per day,
-- so days added to a class later are covered too. The camp's local day decides. Working days (classes.weekdays) do not limit access.
CREATE TABLE public.class_instructor_windows (
    org_id uuid NOT NULL,
    class_id uuid NOT NULL,
    person_id uuid NOT NULL,
    starts_on date,
    ends_on date,
    PRIMARY KEY (class_id, person_id),
    CONSTRAINT class_instructor_windows_order CHECK (ends_on >= starts_on),
    FOREIGN KEY (org_id, class_id) REFERENCES public.classes (org_id, id) ON DELETE CASCADE,
    FOREIGN KEY (org_id, person_id) REFERENCES public.people (org_id, id) ON DELETE CASCADE
);
CREATE INDEX class_instructor_windows_org_person_idx ON public.class_instructor_windows (org_id, person_id);
CREATE INDEX class_instructor_windows_org_class_idx ON public.class_instructor_windows (org_id, class_id);

ALTER TABLE public.class_instructor_windows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_instructor_windows FORCE ROW LEVEL SECURITY;
CREATE POLICY class_instructor_windows_member_read ON public.class_instructor_windows FOR SELECT TO buxa_app
    USING (org_id = public.current_org() AND public.is_member(org_id) IS NOT NULL);
CREATE POLICY class_instructor_windows_staff ON public.class_instructor_windows TO buxa_app
    USING (org_id = public.current_org() AND public.is_member(org_id) IN ('staff', 'admin', 'owner'))
    WITH CHECK (org_id = public.current_org() AND public.is_member(org_id) IN ('staff', 'admin', 'owner'));
GRANT SELECT, INSERT, DELETE ON TABLE public.class_instructor_windows TO buxa_app;

-- Whether the person's dates on the class include the camp's today.
CREATE FUNCTION public.buxa_assignment_open(p_org_id uuid, p_class_id uuid, p_person_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM public.class_instructor_windows w
      JOIN public.orgs o ON o.id = w.org_id
     WHERE w.org_id = p_org_id AND w.class_id = p_class_id AND w.person_id = p_person_id
       AND ((now() AT TIME ZONE o.timezone)::date < w.starts_on OR (now() AT TIME ZONE o.timezone)::date > w.ends_on)
  )
$$;

-- The classes the signed-in instructor is assigned to but whose dates do not include today. Empty for everyone else.
CREATE FUNCTION public.buxa_closed_class_ids() RETURNS uuid[]
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT COALESCE(array_agg(DISTINCT cm.class_id), '{}')
    FROM public.org_members m
    JOIN public.people p ON p.org_id = m.org_id AND p.user_id = m.user_id
    JOIN public.person_roles r ON r.org_id = p.org_id AND r.person_id = p.id AND r.role = 'instructor'
    JOIN public.session_instructors si ON si.org_id = p.org_id AND si.person_id = p.id
    JOIN public.class_meetings cm ON cm.org_id = si.org_id AND cm.id = si.class_meeting_id
   WHERE m.org_id = public.current_org() AND m.user_id = public.current_user_id() AND m.role = 'viewer'
     AND NOT public.buxa_assignment_open(m.org_id, cm.class_id, p.id)
$$;

-- Whether a person's records are hidden from the signed-in instructor: they have a place in a class whose dates are over (or not
-- begun), and are not otherwise theirs to see (enrolled in an open class of theirs, their own record, or their child).
CREATE FUNCTION public.buxa_window_hides(p_person_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT EXISTS (
      SELECT 1 FROM public.enrolments e
       WHERE e.org_id = public.current_org() AND e.person_id = p_person_id AND e.status <> 'cancelled'
         AND e.class_id = ANY (public.buxa_closed_class_ids())
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.enrolments e
        JOIN public.class_meetings cm ON cm.org_id = e.org_id AND cm.class_id = e.class_id
        JOIN public.session_instructors si ON si.org_id = cm.org_id AND si.class_meeting_id = cm.id
        JOIN public.people t ON t.org_id = si.org_id AND t.id = si.person_id
       WHERE e.org_id = public.current_org() AND e.person_id = p_person_id AND e.status = 'enrolled'
         AND t.user_id = public.current_user_id()
         AND e.class_id <> ALL (public.buxa_closed_class_ids())
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.people p
       WHERE p.org_id = public.current_org() AND p.id = p_person_id AND p.user_id = public.current_user_id()
    )
    AND NOT public.guardian_can_see_person(p_person_id)
$$;

REVOKE ALL ON FUNCTION public.buxa_assignment_open(uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.buxa_closed_class_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.buxa_window_hides(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_assignment_open(uuid, uuid, uuid) TO buxa_app;
GRANT EXECUTE ON FUNCTION public.buxa_closed_class_ids() TO buxa_app;
GRANT EXECUTE ON FUNCTION public.buxa_window_hides(uuid) TO buxa_app;

-- Restrictive: these narrow the existing policies. For anyone with no closed class the first test is true and nothing changes.
CREATE POLICY enrolments_instructor_window ON public.enrolments AS RESTRICTIVE FOR SELECT TO buxa_app
    USING (class_id <> ALL ((SELECT public.buxa_closed_class_ids())::uuid[]) OR public.guardian_can_see_person(person_id));

CREATE POLICY people_instructor_window ON public.people AS RESTRICTIVE FOR SELECT TO buxa_app
    USING (cardinality((SELECT public.buxa_closed_class_ids())) = 0 OR NOT public.buxa_window_hides(id));
CREATE POLICY check_ins_instructor_window ON public.check_ins AS RESTRICTIVE FOR SELECT TO buxa_app
    USING (cardinality((SELECT public.buxa_closed_class_ids())) = 0 OR NOT public.buxa_window_hides(person_id));
CREATE POLICY memberships_instructor_window ON public.memberships AS RESTRICTIVE FOR SELECT TO buxa_app
    USING (cardinality((SELECT public.buxa_closed_class_ids())) = 0 OR NOT public.buxa_window_hides(person_id));
CREATE POLICY household_members_instructor_window ON public.household_members AS RESTRICTIVE FOR SELECT TO buxa_app
    USING (cardinality((SELECT public.buxa_closed_class_ids())) = 0 OR NOT public.buxa_window_hides(person_id));
CREATE POLICY registration_classes_instructor_window ON public.registration_classes AS RESTRICTIVE FOR SELECT TO buxa_app
    USING (cardinality((SELECT public.buxa_closed_class_ids())) = 0 OR NOT public.buxa_window_hides(person_id));
CREATE POLICY waiver_signatures_instructor_window ON public.waiver_signatures AS RESTRICTIVE FOR SELECT TO buxa_app
    USING (cardinality((SELECT public.buxa_closed_class_ids())) = 0 OR NOT public.buxa_window_hides(camper_person_id));

-- ===== 0008_volunteer_check_in.sql =====

-- Volunteers (#608): a viewer whose person holds the participant role, and not the instructor role, may check people in and out and
-- nothing else. Until now every member could read and write the tables below. Row security cannot hide single columns, so the names
-- and contact columns of `people` are still readable to the request role; the server returns only names to a volunteer.

-- The one definition of the volunteer view, read by the server (buxa_volunteer_kind) and the policies. 'check_in' needs a person who
-- is not archived and not under 18 on the camp's day; any other volunteer gets 'no_check_in'. NULL: not a volunteer.
CREATE FUNCTION public.buxa_volunteer_kind(p_org uuid) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT CASE
           WHEN bool_and(p.archived_at IS NULL
                         AND (p.date_of_birth IS NULL
                              OR p.date_of_birth <= ((now() AT TIME ZONE o.timezone)::date - interval '18 years')::date))
             THEN 'check_in'
           ELSE 'no_check_in'
         END
    FROM people p
    JOIN orgs o ON o.id = p.org_id
    JOIN person_roles r ON r.org_id = p.org_id AND r.person_id = p.id AND r.role = 'participant'
   WHERE p.org_id = p_org AND p.user_id = current_user_id() AND is_member(p_org) = 'viewer'
     AND NOT EXISTS (SELECT 1 FROM people q JOIN person_roles i ON i.org_id = q.org_id AND i.person_id = q.id
                      WHERE q.org_id = p_org AND q.user_id = current_user_id() AND i.role = 'instructor')
  HAVING count(*) > 0
$$;
REVOKE ALL ON FUNCTION public.buxa_volunteer_kind(uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.buxa_volunteer_kind(uuid) TO buxa_app;

-- Records a volunteer has no use for: not readable and not writable through membership. A volunteer who is also a parent keeps what
-- the guardian policies give, because only the member policies are narrowed.
DO $$
DECLARE
  p record;
  v_not text := ' AND (SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL';
BEGIN
  FOR p IN
    SELECT schemaname, tablename, policyname, qual, with_check FROM pg_policies
     WHERE schemaname = 'public' AND policyname = ANY (ARRAY[
       'registrations_tenant', 'registration_forms_tenant', 'registration_form_versions_tenant',
       'registration_form_sessions_tenant', 'registration_sessions_tenant', 'registration_files_member_read',
       'registration_form_files_member_read', 'waiver_versions_member_read', 'seat_holds_tenant',
       'meeting_participants_tenant', 'meeting_attendance_tenant', 'task_child_mentions_member_read',
       'project_summaries_project_read'])
  LOOP
    EXECUTE format('ALTER POLICY %I ON %I.%I USING ((%s)%s)', p.policyname, p.schemaname, p.tablename, p.qual, v_not);
    IF p.with_check IS NOT NULL THEN
      EXECUTE format('ALTER POLICY %I ON %I.%I WITH CHECK ((%s)%s)',
                     p.policyname, p.schemaname, p.tablename, p.with_check, v_not);
    END IF;
  END LOOP;
END $$;

-- Records check-in reads: a volunteer may not change them. This includes person_roles, so a volunteer cannot drop its own role.
DO $$
DECLARE
  t text;
  v_is_not text := '(SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL';
BEGIN
  FOREACH t IN ARRAY ARRAY['people', 'person_roles', 'households', 'household_members', 'memberships', 'sessions', 'classes',
                           'class_meetings', 'enrolments'] LOOP
    EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR INSERT TO buxa_app WITH CHECK (%s)',
                   t || '_volunteer_insert', t, v_is_not);
    EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR UPDATE TO buxa_app USING (%s)',
                   t || '_volunteer_update', t, v_is_not);
    EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR DELETE TO buxa_app USING (%s)',
                   t || '_volunteer_delete', t, v_is_not);
  END LOOP;
END $$;

-- Visits. A volunteer reads who is on site and the visits they closed, not the log.
CREATE POLICY check_ins_volunteer_read ON public.check_ins AS RESTRICTIVE FOR SELECT TO buxa_app
  USING ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL
         OR checked_out_at IS NULL OR checked_out_by = public.current_user_id()
         OR public.guardian_can_see_person(person_id));
-- A check-in is an open visit in the volunteer's own name, with no override.
CREATE POLICY check_ins_volunteer_insert ON public.check_ins AS RESTRICTIVE FOR INSERT TO buxa_app
  WITH CHECK ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL
              OR ((SELECT public.buxa_volunteer_kind(public.current_org())) = 'check_in'
                  AND checked_in_by = public.current_user_id() AND checked_out_at IS NULL AND override_reason IS NULL));
-- A check-out closes an open visit in the volunteer's own name. The trigger below keeps the rest of the row as it was.
CREATE POLICY check_ins_volunteer_update ON public.check_ins AS RESTRICTIVE FOR UPDATE TO buxa_app
  USING ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL
         OR ((SELECT public.buxa_volunteer_kind(public.current_org())) = 'check_in' AND checked_out_at IS NULL))
  WITH CHECK ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL
              OR (checked_out_at IS NOT NULL AND checked_out_by = public.current_user_id()));
CREATE POLICY check_ins_volunteer_delete ON public.check_ins AS RESTRICTIVE FOR DELETE TO buxa_app
  USING ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL);

CREATE FUNCTION public.check_ins_volunteer_check_out_only() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF public.buxa_volunteer_kind(OLD.org_id) IS NOT NULL
     AND ROW(NEW.org_id, NEW.person_id, NEW.checked_in_at, NEW.checked_in_by, NEW.method, NEW.override_reason, NEW.session_id,
             NEW.session_unassigned)
         IS DISTINCT FROM
         ROW(OLD.org_id, OLD.person_id, OLD.checked_in_at, OLD.checked_in_by, OLD.method, OLD.override_reason, OLD.session_id,
             OLD.session_unassigned) THEN
    RAISE EXCEPTION 'A volunteer can only check a visit out' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER check_ins_volunteer_check_out_only BEFORE UPDATE ON public.check_ins
  FOR EACH ROW EXECUTE FUNCTION public.check_ins_volunteer_check_out_only();

-- The scheduled jobs act as one member of each camp. Viewers go last, so a job never acts as a volunteer, whom the policies above
-- would stop.
CREATE OR REPLACE FUNCTION public.buxa_camps_with_open_camper_visits() RETURNS TABLE(org_id uuid, user_id uuid, timezone text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT c.org_id,
         (SELECT m.user_id FROM org_members m WHERE m.org_id = c.org_id
           ORDER BY (m.role = 'viewer'), m.created_at, m.user_id LIMIT 1),
         o.timezone
    FROM (SELECT DISTINCT v.org_id
            FROM check_ins v
            JOIN person_roles r ON r.org_id = v.org_id AND r.person_id = v.person_id
           WHERE v.checked_out_at IS NULL AND r.role = 'camper') c
    JOIN orgs o ON o.id = c.org_id
   ORDER BY c.org_id
$$;

CREATE OR REPLACE FUNCTION public.buxa_orgs_with_expired_holds() RETURNS TABLE(org_id uuid, user_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT e.org_id, (SELECT m.user_id FROM org_members m WHERE m.org_id = e.org_id
                     ORDER BY (m.role = 'viewer'), m.created_at, m.user_id LIMIT 1)
    FROM (SELECT DISTINCT h.org_id FROM seat_holds h WHERE h.released_at IS NULL AND h.expires_at <= now()) e
   ORDER BY e.org_id
$$;

-- ===== 0009_meeting_participation.sql =====

-- Participation (#501). meeting_participants was created empty and nothing filled it. A row now follows from an enrolled place:
-- one per camper per meeting of the class. Triggers keep it, so every write path (registration, waitlist, class days, import) is
-- covered. A place that stops being enrolled loses its rows, except those with attendance, which are history; reads of the
-- schedule therefore also check that the enrolment is still enrolled.

-- Rows written by the triggers below mirror places the enrolment rules already accepted. Class days can be retimed into an overlap
-- after that, and refusing the row would block the class edit or drop the day from the schedule. Direct writes are still checked.
CREATE OR REPLACE FUNCTION public.meeting_participants_refuse_overlap() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  IF EXISTS (SELECT 1 FROM public.enrolments e
              WHERE e.org_id = NEW.org_id AND e.id = NEW.enrolment_id AND e.overridden) THEN
    RETURN NEW;
  END IF;

  -- Two inserts for the same person are serialised, so two concurrent enrolments cannot both pass the check.
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.org_id::text || ':' || NEW.person_id::text, 0));

  IF EXISTS (
    SELECT 1
      FROM public.meeting_participants other
      JOIN public.class_meetings theirs ON theirs.org_id = other.org_id AND theirs.id = other.meeting_id AND theirs.status = 'active'
      JOIN public.class_meetings mine ON mine.org_id = NEW.org_id AND mine.id = NEW.meeting_id
     WHERE other.org_id = NEW.org_id
       AND other.person_id = NEW.person_id
       AND other.meeting_id <> NEW.meeting_id
       AND tstzrange(mine.starts_at, mine.ends_at) && tstzrange(theirs.starts_at, theirs.ends_at)
  ) THEN
    RAISE EXCEPTION 'this child is already scheduled in a meeting that overlaps this one'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'meeting_participants_overlap';
  END IF;

  RETURN NEW;
END $$;

-- SECURITY DEFINER: whoever may write the enrolment or the class day must get the rows, whatever they may read themselves.
CREATE FUNCTION public.enrolments_sync_participants() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.status = 'enrolled' AND OLD.status = 'enrolled' AND NEW.class_id = OLD.class_id AND NEW.person_id = OLD.person_id THEN
      RETURN NULL;
    END IF;
    DELETE FROM public.meeting_participants mp
     WHERE mp.org_id = OLD.org_id AND mp.enrolment_id = OLD.id
       AND NOT EXISTS (SELECT 1 FROM public.meeting_attendance a
                        WHERE a.org_id = mp.org_id AND a.meeting_id = mp.meeting_id AND a.person_id = mp.person_id);
  END IF;
  IF NEW.status = 'enrolled' THEN
    -- Waits for a class day being added at the same moment, so neither misses the other.
    PERFORM 1 FROM public.classes WHERE id = NEW.class_id FOR NO KEY UPDATE;
    INSERT INTO public.meeting_participants (org_id, meeting_id, person_id, enrolment_id)
    SELECT cm.org_id, cm.id, NEW.person_id, NEW.id FROM public.class_meetings cm
     WHERE cm.org_id = NEW.org_id AND cm.class_id = NEW.class_id
    ON CONFLICT (org_id, meeting_id, person_id) DO UPDATE SET enrolment_id = EXCLUDED.enrolment_id;
  END IF;
  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION public.enrolments_sync_participants() FROM PUBLIC;

CREATE TRIGGER enrolments_participants AFTER INSERT OR UPDATE OF status, class_id, person_id ON public.enrolments
    FOR EACH ROW EXECUTE FUNCTION public.enrolments_sync_participants();

CREATE FUNCTION public.class_meetings_sync_participants() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.class_id = OLD.class_id THEN
      RETURN NULL;
    END IF;
    DELETE FROM public.meeting_participants mp
     WHERE mp.org_id = NEW.org_id AND mp.meeting_id = NEW.id
       AND NOT EXISTS (SELECT 1 FROM public.meeting_attendance a
                        WHERE a.org_id = mp.org_id AND a.meeting_id = mp.meeting_id AND a.person_id = mp.person_id);
  END IF;
  PERFORM 1 FROM public.classes WHERE id = NEW.class_id FOR NO KEY UPDATE;
  INSERT INTO public.meeting_participants (org_id, meeting_id, person_id, enrolment_id)
  SELECT NEW.org_id, NEW.id, e.person_id, e.id FROM public.enrolments e
   WHERE e.org_id = NEW.org_id AND e.class_id = NEW.class_id AND e.status = 'enrolled'
  ON CONFLICT (org_id, meeting_id, person_id) DO NOTHING;
  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION public.class_meetings_sync_participants() FROM PUBLIC;

CREATE TRIGGER class_meetings_participants AFTER INSERT OR UPDATE OF class_id ON public.class_meetings
    FOR EACH ROW EXECUTE FUNCTION public.class_meetings_sync_participants();

-- Places enrolled before this migration.
ALTER TABLE public.meeting_participants DISABLE TRIGGER meeting_participants_overlap;
INSERT INTO public.meeting_participants (org_id, meeting_id, person_id, enrolment_id)
SELECT e.org_id, cm.id, e.person_id, e.id
  FROM public.enrolments e
  JOIN public.class_meetings cm ON cm.org_id = e.org_id AND cm.class_id = e.class_id
 WHERE e.status = 'enrolled'
ON CONFLICT (org_id, meeting_id, person_id) DO NOTHING;
ALTER TABLE public.meeting_participants ENABLE TRIGGER meeting_participants_overlap;

-- Instructor access window (#551): outside their dates on a class, an instructor neither reads nor writes its participants or
-- attendance. The volunteer limits (#608) already narrow the member policies on both tables.
DO $$
DECLARE
  t text;
  v_open text;
BEGIN
  FOREACH t IN ARRAY ARRAY['meeting_participants', 'meeting_attendance'] LOOP
    v_open := format('(cardinality((SELECT public.buxa_closed_class_ids())) = 0 OR NOT EXISTS (
        SELECT 1 FROM public.class_meetings cm WHERE cm.org_id = %1$I.org_id AND cm.id = %1$I.meeting_id
           AND cm.class_id = ANY ((SELECT public.buxa_closed_class_ids())::uuid[])))', t);
    EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR SELECT TO buxa_app USING (%s OR public.guardian_can_see_person(person_id))',
                   t || '_instructor_window', t, v_open);
    EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR INSERT TO buxa_app WITH CHECK (%s)',
                   t || '_instructor_window_insert', t, v_open);
    EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR UPDATE TO buxa_app USING (%s)',
                   t || '_instructor_window_update', t, v_open);
    EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR DELETE TO buxa_app USING (%s)',
                   t || '_instructor_window_delete', t, v_open);
  END LOOP;
END $$;

-- A parent reads their own child's participation, and every day of a class the child is enrolled in (before, only the one day the
-- enrolment names).
CREATE POLICY meeting_participants_guardian_read ON public.meeting_participants FOR SELECT TO buxa_app
    USING (org_id = public.current_org() AND public.guardian_can_see_person(person_id));
ALTER POLICY class_meetings_guardian_read ON public.class_meetings
    USING (org_id = public.current_org() AND EXISTS (
      SELECT 1 FROM public.enrolments e
       WHERE e.org_id = class_meetings.org_id AND e.class_id = class_meetings.class_id AND e.status = 'enrolled'
         AND public.guardian_can_see_person(e.person_id)));

-- ===== 0010_staff_rights.sql =====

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

-- ===== 0011_class_register.sql =====

-- Class register (#501): who may mark class attendance, and schedules that start on the day a camper joins.

-- The database's side of class_attendance:record. Staff and above mark any class day up to the camp's today. An instructor (the
-- instructor view) marks only a day it is assigned to, on that day, within its access dates (0007). A cancelled day is never marked.
CREATE FUNCTION public.buxa_can_mark_attendance(p_org_id uuid, p_meeting_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.class_meetings cm
      JOIN public.orgs o ON o.id = cm.org_id
     WHERE cm.org_id = p_org_id AND cm.id = p_meeting_id AND cm.status = 'active'
       AND CASE
             WHEN public.is_member(p_org_id) IN ('staff', 'admin', 'owner')
               THEN (cm.starts_at AT TIME ZONE o.timezone)::date <= (now() AT TIME ZONE o.timezone)::date
             WHEN public.is_member(p_org_id) = 'viewer'
               THEN (cm.starts_at AT TIME ZONE o.timezone)::date = (now() AT TIME ZONE o.timezone)::date
                    AND EXISTS (
                      SELECT 1 FROM public.people p
                        JOIN public.person_roles r ON r.org_id = p.org_id AND r.person_id = p.id AND r.role = 'instructor'
                        JOIN public.session_instructors si ON si.org_id = p.org_id AND si.person_id = p.id
                       WHERE p.org_id = p_org_id AND p.user_id = public.current_user_id() AND si.class_meeting_id = cm.id
                         AND public.buxa_assignment_open(p_org_id, cm.class_id, p.id))
             ELSE false
           END
  )
$$;
REVOKE ALL ON FUNCTION public.buxa_can_mark_attendance(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_can_mark_attendance(uuid, uuid) TO buxa_app;

-- Restrictive, so they narrow the member policy. A mark is always in the name of whoever wrote it.
CREATE POLICY meeting_attendance_mark_insert ON public.meeting_attendance AS RESTRICTIVE FOR INSERT TO buxa_app
    WITH CHECK (public.buxa_can_mark_attendance(org_id, meeting_id) AND recorded_by = public.current_user_id());
CREATE POLICY meeting_attendance_mark_update ON public.meeting_attendance AS RESTRICTIVE FOR UPDATE TO buxa_app
    USING (public.buxa_can_mark_attendance(org_id, meeting_id))
    WITH CHECK (public.buxa_can_mark_attendance(org_id, meeting_id) AND recorded_by = public.current_user_id());
CREATE POLICY meeting_attendance_mark_delete ON public.meeting_attendance AS RESTRICTIVE FOR DELETE TO buxa_app
    USING (public.buxa_can_mark_attendance(org_id, meeting_id));

-- Participants follow from enrolments through the SECURITY DEFINER triggers; the app never writes them. Deleting one would also
-- delete its attendance.
REVOKE INSERT, UPDATE, DELETE ON TABLE public.meeting_participants FROM buxa_app;

-- When the current place began. created_at is not enough: a waitlisted camper joins when promoted, not when added.
ALTER TABLE public.enrolments ADD COLUMN enrolled_at timestamptz;
-- For places that exist now, when the enrolment was made is the best record of when the camper joined.
UPDATE public.enrolments SET enrolled_at = created_at WHERE status = 'enrolled';

CREATE FUNCTION public.enrolments_stamp_enrolled_at() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status = 'enrolled' THEN
      NEW.enrolled_at := COALESCE(NEW.enrolled_at, now());
    END IF;
  ELSIF NEW.status = 'enrolled' AND (OLD.status <> 'enrolled' OR NEW.class_id <> OLD.class_id) THEN
    NEW.enrolled_at := now();
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.enrolments_stamp_enrolled_at() FROM PUBLIC;
CREATE TRIGGER enrolments_enrolled_at BEFORE INSERT OR UPDATE OF status, class_id ON public.enrolments
    FOR EACH ROW EXECUTE FUNCTION public.enrolments_stamp_enrolled_at();

-- As in 0009, except that only the days from the one the camper joined (camp time) are scheduled.
CREATE OR REPLACE FUNCTION public.enrolments_sync_participants() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.status = 'enrolled' AND OLD.status = 'enrolled' AND NEW.class_id = OLD.class_id AND NEW.person_id = OLD.person_id THEN
      RETURN NULL;
    END IF;
    DELETE FROM public.meeting_participants mp
     WHERE mp.org_id = OLD.org_id AND mp.enrolment_id = OLD.id
       AND NOT EXISTS (SELECT 1 FROM public.meeting_attendance a
                        WHERE a.org_id = mp.org_id AND a.meeting_id = mp.meeting_id AND a.person_id = mp.person_id);
  END IF;
  IF NEW.status = 'enrolled' THEN
    -- Waits for a class day being added at the same moment, so neither misses the other.
    PERFORM 1 FROM public.classes WHERE id = NEW.class_id FOR NO KEY UPDATE;
    INSERT INTO public.meeting_participants (org_id, meeting_id, person_id, enrolment_id)
    SELECT cm.org_id, cm.id, NEW.person_id, NEW.id FROM public.class_meetings cm
      JOIN public.orgs o ON o.id = cm.org_id
     WHERE cm.org_id = NEW.org_id AND cm.class_id = NEW.class_id
       AND (cm.starts_at AT TIME ZONE o.timezone)::date >= (NEW.enrolled_at AT TIME ZONE o.timezone)::date
    ON CONFLICT (org_id, meeting_id, person_id) DO UPDATE SET enrolment_id = EXCLUDED.enrolment_id;
  END IF;
  RETURN NULL;
END $$;

-- As in 0009, and a day moved to another date is re-checked against each camper's join day.
CREATE OR REPLACE FUNCTION public.class_meetings_sync_participants() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.class_id = OLD.class_id AND NEW.starts_at = OLD.starts_at THEN
      RETURN NULL;
    END IF;
    DELETE FROM public.meeting_participants mp
     USING public.enrolments e, public.orgs o
     WHERE mp.org_id = NEW.org_id AND mp.meeting_id = NEW.id
       AND e.org_id = mp.org_id AND e.id = mp.enrolment_id AND o.id = mp.org_id
       AND (NEW.class_id <> OLD.class_id
            OR (NEW.starts_at AT TIME ZONE o.timezone)::date < (e.enrolled_at AT TIME ZONE o.timezone)::date)
       AND NOT EXISTS (SELECT 1 FROM public.meeting_attendance a
                        WHERE a.org_id = mp.org_id AND a.meeting_id = mp.meeting_id AND a.person_id = mp.person_id);
  END IF;
  PERFORM 1 FROM public.classes WHERE id = NEW.class_id FOR NO KEY UPDATE;
  INSERT INTO public.meeting_participants (org_id, meeting_id, person_id, enrolment_id)
  SELECT NEW.org_id, NEW.id, e.person_id, e.id FROM public.enrolments e
    JOIN public.orgs o ON o.id = e.org_id
   WHERE e.org_id = NEW.org_id AND e.class_id = NEW.class_id AND e.status = 'enrolled'
     AND (NEW.starts_at AT TIME ZONE o.timezone)::date >= (e.enrolled_at AT TIME ZONE o.timezone)::date
  ON CONFLICT (org_id, meeting_id, person_id) DO NOTHING;
  RETURN NULL;
END $$;

CREATE OR REPLACE TRIGGER class_meetings_participants AFTER INSERT OR UPDATE OF class_id, starts_at ON public.class_meetings
    FOR EACH ROW EXECUTE FUNCTION public.class_meetings_sync_participants();

-- Days before a camper joined that 0009 scheduled anyway. A day with attendance is history and stays.
DELETE FROM public.meeting_participants mp
 USING public.enrolments e, public.class_meetings cm, public.orgs o
 WHERE e.org_id = mp.org_id AND e.id = mp.enrolment_id AND e.status = 'enrolled'
   AND cm.org_id = mp.org_id AND cm.id = mp.meeting_id AND o.id = mp.org_id
   AND (cm.starts_at AT TIME ZONE o.timezone)::date < (e.enrolled_at AT TIME ZONE o.timezone)::date
   AND NOT EXISTS (SELECT 1 FROM public.meeting_attendance a
                    WHERE a.org_id = mp.org_id AND a.meeting_id = mp.meeting_id AND a.person_id = mp.person_id);

-- ===== 0012_checkin_kiosk.sql =====

-- Check-in kiosk (tablet): a link per session, and short 4-digit codes that a confirmed phone shows and the tablet redeems.
--
-- A kiosk link has two tokens. The tablet's token opens the kiosk page. The token in the kiosk's QR code is derived from it by the
-- server and only opens the family phone flow, so a parent who scans the QR code cannot open the keypad. Both are stored as keyed hashes.
--
-- Wrong code entries are counted here, under a row lock, so the limits hold however many requests arrive at once:
-- 10 wrong entries in 10 minutes or 30 in 24 hours for one link, and 10 in 10 minutes for one client address.
-- The numbers are in libs/domain/src/gate/rules.ts and docs/security.md, section 2: change them together.

CREATE TABLE public.kiosk_links (
    id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
    session_id uuid NOT NULL,
    kiosk_hash bytea NOT NULL UNIQUE CHECK (octet_length(kiosk_hash) = 32),
    phone_hash bytea NOT NULL UNIQUE CHECK (octet_length(phone_hash) = 32),
    token_ciphertext bytea NOT NULL,
    token_iv bytea NOT NULL CHECK (octet_length(token_iv) = 12),
    token_auth_tag bytea NOT NULL CHECK (octet_length(token_auth_tag) = 16),
    created_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
    revoked_at timestamptz,
    revoked_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
    wrong_window_start timestamptz,
    wrong_count integer NOT NULL DEFAULT 0,
    wrong_day_start timestamptz,
    wrong_day_count integer NOT NULL DEFAULT 0,
    UNIQUE (org_id, id),
    FOREIGN KEY (org_id, session_id) REFERENCES public.sessions(org_id, id) ON DELETE CASCADE
);
-- One live link per session: a new one replaces the old.
CREATE UNIQUE INDEX kiosk_links_live_session_idx ON public.kiosk_links (org_id, session_id) WHERE revoked_at IS NULL;
CREATE INDEX kiosk_links_session_fk_idx ON public.kiosk_links (org_id, session_id);
CREATE INDEX kiosk_links_created_by_fk_idx ON public.kiosk_links (created_by);
CREATE INDEX kiosk_links_revoked_by_fk_idx ON public.kiosk_links (revoked_by);

CREATE FUNCTION public.kiosk_links_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at THEN
    RAISE EXCEPTION 'A revoked kiosk link cannot be reinstated' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.org_id IS DISTINCT FROM OLD.org_id OR NEW.session_id IS DISTINCT FROM OLD.session_id
     OR NEW.kiosk_hash IS DISTINCT FROM OLD.kiosk_hash OR NEW.phone_hash IS DISTINCT FROM OLD.phone_hash THEN
    RAISE EXCEPTION 'A kiosk link identity cannot be changed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER kiosk_links_guard BEFORE UPDATE ON public.kiosk_links FOR EACH ROW EXECUTE FUNCTION public.kiosk_links_guard();

ALTER TABLE public.kiosk_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kiosk_links FORCE ROW LEVEL SECURITY;
CREATE POLICY kiosk_links_staff ON public.kiosk_links TO buxa_app
  USING (org_id = public.current_org()
         AND (SELECT public.is_member(public.current_org())) = ANY (ARRAY['owner'::public.org_role, 'admin'::public.org_role, 'staff'::public.org_role]))
  WITH CHECK (org_id = public.current_org()
         AND (SELECT public.is_member(public.current_org())) = ANY (ARRAY['owner'::public.org_role, 'admin'::public.org_role, 'staff'::public.org_role]));
GRANT SELECT, INSERT, UPDATE ON public.kiosk_links TO buxa_app;

-- A code a phone asked for. Once redeemed it carries a short-lived grant, held only in the kiosk page's memory, for that
-- household's children in that session. The request role has no access: only the functions below touch it.
CREATE TABLE public.kiosk_codes (
    id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
    link_id uuid NOT NULL,
    household_id uuid NOT NULL,
    device_id uuid NOT NULL,
    code_hash bytea NOT NULL CHECK (octet_length(code_hash) = 32),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    used_at timestamptz,
    grant_hash bytea UNIQUE CHECK (octet_length(grant_hash) = 32),
    grant_expires_at timestamptz,
    closed_at timestamptz,
    FOREIGN KEY (org_id, link_id) REFERENCES public.kiosk_links(org_id, id) ON DELETE CASCADE,
    FOREIGN KEY (org_id, household_id) REFERENCES public.households(org_id, id) ON DELETE CASCADE,
    FOREIGN KEY (org_id, device_id) REFERENCES public.device_tokens(org_id, id) ON DELETE CASCADE
);
-- Unique among the codes of a link that are not used up.
CREATE UNIQUE INDEX kiosk_codes_live_code_idx ON public.kiosk_codes (link_id, code_hash) WHERE used_at IS NULL;
CREATE INDEX kiosk_codes_link_fk_idx ON public.kiosk_codes (org_id, link_id);
CREATE INDEX kiosk_codes_household_fk_idx ON public.kiosk_codes (org_id, household_id);
CREATE INDEX kiosk_codes_device_fk_idx ON public.kiosk_codes (org_id, device_id);

ALTER TABLE public.kiosk_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kiosk_codes FORCE ROW LEVEL SECURITY;
CREATE POLICY kiosk_codes_deny ON public.kiosk_codes TO buxa_app USING (false) WITH CHECK (false);

-- Internal. A link works while it is not revoked, its camp is not archived, and its session is live and has not ended in camp time.
-- The last day is the session's end date, or, with none, its last active class date; with neither, the session has not ended.
CREATE FUNCTION public.buxa_kiosk_link_live(p_link uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1 FROM kiosk_links k
      JOIN orgs o ON o.id = k.org_id AND o.archived_at IS NULL
      JOIN sessions s ON s.org_id = k.org_id AND s.id = k.session_id AND s.status = 'live' AND s.archived_at IS NULL
     WHERE k.id = p_link AND k.revoked_at IS NULL
       AND (now() AT TIME ZONE o.timezone)::date <= COALESCE(
             s.ends_on,
             (SELECT max((m.ends_at AT TIME ZONE o.timezone)::date) FROM class_meetings m
               WHERE m.org_id = s.org_id AND m.session_id = s.id AND m.status = 'active'),
             (now() AT TIME ZONE o.timezone)::date))
$$;
REVOKE ALL ON FUNCTION public.buxa_kiosk_link_live(uuid) FROM PUBLIC;

-- A live link by one of its two tokens: 'kiosk' (the tablet) or 'phone' (the QR code).
CREATE FUNCTION public.buxa_kiosk_link_v1(p_hash bytea, p_surface text)
    RETURNS TABLE(link_id uuid, org_id uuid, camp_name text, camp_timezone text, session_id uuid, session_name text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT k.id, o.id, o.name, o.timezone, s.id, s.name
    FROM kiosk_links k
    JOIN orgs o ON o.id = k.org_id
    JOIN sessions s ON s.org_id = k.org_id AND s.id = k.session_id
   WHERE CASE p_surface WHEN 'kiosk' THEN k.kiosk_hash = p_hash WHEN 'phone' THEN k.phone_hash = p_hash ELSE false END
     AND buxa_kiosk_link_live(k.id)
$$;
REVOKE ALL ON FUNCTION public.buxa_kiosk_link_v1(bytea, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_kiosk_link_v1(bytea, text) TO buxa_app;

-- A confirmed phone asks for a code: only with a live device of the link's camp, and a child of that household booked today in
-- the link's session. A new code voids the household's earlier one. 'collision' asks the caller to try another code.
CREATE FUNCTION public.buxa_kiosk_issue_code_v1(p_phone_hash bytea, p_device_hash bytea, p_code_hash bytea, p_ttl_seconds integer)
    RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  k RECORD;
  d RECORD;
  v_id uuid;
BEGIN
  SELECT x.id, x.org_id, x.session_id INTO k FROM kiosk_links x WHERE x.phone_hash = p_phone_hash FOR UPDATE;
  IF NOT FOUND OR NOT buxa_kiosk_link_live(k.id) THEN
    RETURN 'refused';
  END IF;
  SELECT t.id, t.household_id INTO d FROM device_tokens t
   WHERE t.token_hash = p_device_hash AND t.org_id = k.org_id AND t.revoked_at IS NULL AND t.expires_at > now();
  IF NOT FOUND THEN
    RETURN 'refused';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM buxa_booked_today(k.org_id, d.household_id) b WHERE b.session_id = k.session_id) THEN
    RETURN 'nothing';
  END IF;

  DELETE FROM kiosk_codes c WHERE c.link_id = k.id AND c.created_at < now() - interval '1 day';
  UPDATE kiosk_codes c SET used_at = now()
   WHERE c.link_id = k.id AND c.used_at IS NULL AND (c.household_id = d.household_id OR c.expires_at <= now());

  BEGIN
    INSERT INTO kiosk_codes (org_id, link_id, household_id, device_id, code_hash, expires_at)
    VALUES (k.org_id, k.id, d.household_id, d.id, p_code_hash,
            now() + make_interval(secs => LEAST(GREATEST(p_ttl_seconds, 1), 120)))
    RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    RETURN 'collision';
  END;

  INSERT INTO audit_log (org_id, actor_id, action, entity, entity_id, data)
  VALUES (k.org_id, NULL, 'kiosk.code_issue', 'household', d.household_id::text,
          jsonb_build_object('linkId', k.id, 'sessionId', k.session_id, 'deviceId', d.id));
  RETURN 'issued';
END $$;
REVOKE ALL ON FUNCTION public.buxa_kiosk_issue_code_v1(bytea, bytea, bytea, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_kiosk_issue_code_v1(bytea, bytea, bytea, integer) TO buxa_app;

-- The tablet enters a code. 'ok' starts a two-minute grant; 'wrong' is counted; 'locked' looks at no code at all;
-- 'refused' is a link that does not work. p_address_key is the hashed rate-limit key of the client address.
CREATE FUNCTION public.buxa_kiosk_redeem_v1(p_kiosk_hash bytea, p_code_hash bytea, p_grant_hash bytea, p_address_key text)
    RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  k kiosk_links%ROWTYPE;
  c RECORD;
  v_window integer;
  v_day integer;
BEGIN
  SELECT * INTO k FROM kiosk_links x WHERE x.kiosk_hash = p_kiosk_hash FOR UPDATE;
  IF NOT FOUND OR NOT buxa_kiosk_link_live(k.id) THEN
    RETURN 'refused';
  END IF;

  v_window := CASE WHEN k.wrong_window_start > now() - interval '10 minutes' THEN k.wrong_count ELSE 0 END;
  v_day := CASE WHEN k.wrong_day_start > now() - interval '1 day' THEN k.wrong_day_count ELSE 0 END;
  IF v_window >= 10 OR v_day >= 30 OR EXISTS (
       SELECT 1 FROM rate_limits r
        WHERE r.key = p_address_key AND r.window_start > now() - interval '10 minutes' AND r.count >= 10) THEN
    RETURN 'locked';
  END IF;

  SELECT x.id, x.household_id INTO c
    FROM kiosk_codes x
    JOIN device_tokens t ON t.org_id = x.org_id AND t.id = x.device_id AND t.revoked_at IS NULL AND t.expires_at > now()
   WHERE x.link_id = k.id AND x.code_hash = p_code_hash AND x.used_at IS NULL AND x.expires_at > now()
     FOR UPDATE OF x;

  IF FOUND THEN
    UPDATE kiosk_codes SET used_at = now(), grant_hash = p_grant_hash, grant_expires_at = now() + interval '2 minutes'
     WHERE id = c.id;
    INSERT INTO audit_log (org_id, actor_id, action, entity, entity_id, data)
    VALUES (k.org_id, NULL, 'kiosk.code_redeem', 'household', c.household_id::text,
            jsonb_build_object('linkId', k.id, 'sessionId', k.session_id, 'outcome', 'ok'));
    RETURN 'ok';
  END IF;

  UPDATE kiosk_links SET
    wrong_window_start = CASE WHEN wrong_window_start > now() - interval '10 minutes' THEN wrong_window_start ELSE now() END,
    wrong_count = v_window + 1,
    wrong_day_start = CASE WHEN wrong_day_start > now() - interval '1 day' THEN wrong_day_start ELSE now() END,
    wrong_day_count = v_day + 1
   WHERE id = k.id;
  PERFORM rate_limit_hit(p_address_key, 10, 600);
  INSERT INTO audit_log (org_id, actor_id, action, entity, entity_id, data)
  VALUES (k.org_id, NULL, 'kiosk.code_redeem', 'kiosk_link', k.id::text,
          jsonb_build_object('sessionId', k.session_id, 'outcome', 'wrong', 'wrongInWindow', v_window + 1, 'wrongToday', v_day + 1));
  RETURN 'wrong';
END $$;
REVOKE ALL ON FUNCTION public.buxa_kiosk_redeem_v1(bytea, bytea, bytea, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_kiosk_redeem_v1(bytea, bytea, bytea, text) TO buxa_app;

-- Internal. The redeemed code a kiosk page still holds: the grant is live, not closed, for this link, and the phone is not revoked.
CREATE FUNCTION public.buxa_kiosk_grant(p_kiosk_hash bytea, p_grant_hash bytea)
    RETURNS TABLE(code_id uuid, org_id uuid, link_id uuid, session_id uuid, household_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT c.id, k.org_id, k.id, k.session_id, c.household_id
    FROM kiosk_codes c
    JOIN kiosk_links k ON k.org_id = c.org_id AND k.id = c.link_id
    JOIN device_tokens t ON t.org_id = c.org_id AND t.id = c.device_id AND t.revoked_at IS NULL AND t.expires_at > now()
   WHERE c.grant_hash = p_grant_hash AND k.kiosk_hash = p_kiosk_hash
     AND c.grant_expires_at > now() AND c.closed_at IS NULL AND buxa_kiosk_link_live(k.id)
$$;
REVOKE ALL ON FUNCTION public.buxa_kiosk_grant(bytea, bytea) FROM PUBLIC;

-- The household's children booked today in the link's session: first name and family initial only.
CREATE FUNCTION public.buxa_kiosk_children_v1(p_kiosk_hash bytea, p_grant_hash bytea)
    RETURNS TABLE(person_id uuid, given_name text, family_initial text, on_site boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT b.person_id, b.given_name, left(btrim(b.family_name), 1), b.on_site
    FROM buxa_kiosk_grant(p_kiosk_hash, p_grant_hash) g
    CROSS JOIN LATERAL buxa_booked_today(g.org_id, g.household_id) b
   WHERE b.session_id = g.session_id
   ORDER BY b.given_name, b.person_id
$$;
REVOKE ALL ON FUNCTION public.buxa_kiosk_children_v1(bytea, bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_kiosk_children_v1(bytea, bytea) TO buxa_app;

CREATE FUNCTION public.buxa_kiosk_check_in_v1(p_kiosk_hash bytea, p_grant_hash bytea, p_person_id uuid, p_at timestamp with time zone)
    RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  g RECORD;
  b RECORD;
  v_unassigned boolean;
BEGIN
  SELECT * INTO g FROM buxa_kiosk_grant(p_kiosk_hash, p_grant_hash);
  IF NOT FOUND THEN
    RETURN 'refused';
  END IF;
  SELECT bt.on_site INTO b FROM buxa_booked_today(g.org_id, g.household_id) bt
   WHERE bt.person_id = p_person_id AND bt.session_id = g.session_id LIMIT 1;
  IF NOT FOUND THEN
    RETURN 'not_booked';
  END IF;
  IF b.on_site THEN
    RETURN 'already_on_site';
  END IF;

  v_unassigned := NOT EXISTS (
    SELECT 1 FROM assignments a
     WHERE a.org_id = g.org_id AND a.session_id = g.session_id AND a.person_id = p_person_id AND a.active
  );
  BEGIN
    INSERT INTO check_ins (org_id, person_id, checked_in_at, checked_in_by, method, session_id, session_unassigned)
    VALUES (g.org_id, p_person_id, p_at, NULL, 'qr', g.session_id, v_unassigned);
  EXCEPTION WHEN unique_violation THEN
    RETURN 'already_on_site';
  END;

  INSERT INTO audit_log (org_id, actor_id, action, entity, entity_id, data)
  VALUES (g.org_id, NULL, 'attendance.check_in', 'person', p_person_id::text,
          jsonb_build_object('via', 'kiosk', 'sessionId', g.session_id, 'linkId', g.link_id, 'sessionUnassigned', v_unassigned));
  RETURN 'ok';
END $$;
REVOKE ALL ON FUNCTION public.buxa_kiosk_check_in_v1(bytea, bytea, uuid, timestamp with time zone) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_kiosk_check_in_v1(bytea, bytea, uuid, timestamp with time zone) TO buxa_app;

-- Done, or idle: the grant ends now.
CREATE FUNCTION public.buxa_kiosk_close_v1(p_kiosk_hash bytea, p_grant_hash bytea) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  UPDATE kiosk_codes SET closed_at = now()
   WHERE id IN (SELECT g.code_id FROM buxa_kiosk_grant(p_kiosk_hash, p_grant_hash) g)
$$;
REVOKE ALL ON FUNCTION public.buxa_kiosk_close_v1(bytea, bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_kiosk_close_v1(bytea, bytea) TO buxa_app;

-- ===== 0013_reminder_job.sql =====

-- The reminder job has no signed-in user. This gives it only the camps with a due reminder and, for each, an owner to act as, so
-- the reads and writes that follow stay under that camp's row-level security (as buxa_orgs_with_expired_holds does).

CREATE FUNCTION public.buxa_orgs_with_due_reminders(p_now timestamp with time zone)
    RETURNS TABLE(org_id uuid, user_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT e.org_id, (SELECT m.user_id FROM org_members m
                     WHERE m.org_id = e.org_id AND m.role = 'owner' AND (m.expires_at IS NULL OR m.expires_at > now())
                     ORDER BY m.created_at, m.user_id LIMIT 1)
    FROM (SELECT DISTINCT r.org_id FROM session_reminders r
            JOIN orgs o ON o.id = r.org_id AND o.archived_at IS NULL
           WHERE r.status = 'scheduled' AND r.send_at <= p_now) e
   ORDER BY e.org_id
$$;
REVOKE ALL ON FUNCTION public.buxa_orgs_with_due_reminders(timestamp with time zone) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_orgs_with_due_reminders(timestamp with time zone) TO buxa_app;

-- ===== 0014_camp_first_keys.sql =====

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

-- ===== 0015_membership_checked_once.sql =====

-- Check the caller's membership once per query on the four tables large pages scan, not once per row.
--
-- is_member() is SECURITY DEFINER, so it cannot be inlined, and the old rules called it for every row read. The rows the rule
-- allows are unchanged: it already required org_id = current_org(), so asking about current_org() in a subquery gives the same
-- answer, and Postgres works it out once for the statement (as kiosk_links_staff does).

ALTER POLICY people_tenant ON public.people
  USING (org_id = public.current_org() AND (SELECT public.is_member(public.current_org())) IS NOT NULL)
  WITH CHECK (org_id = public.current_org() AND (SELECT public.is_member(public.current_org())) IS NOT NULL);

ALTER POLICY person_roles_tenant ON public.person_roles
  USING (org_id = public.current_org() AND (SELECT public.is_member(public.current_org())) IS NOT NULL)
  WITH CHECK (org_id = public.current_org() AND (SELECT public.is_member(public.current_org())) IS NOT NULL);

ALTER POLICY memberships_tenant ON public.memberships
  USING (org_id = public.current_org() AND (SELECT public.is_member(public.current_org())) IS NOT NULL)
  WITH CHECK (org_id = public.current_org() AND (SELECT public.is_member(public.current_org())) IS NOT NULL);

ALTER POLICY check_ins_tenant ON public.check_ins
  USING (org_id = public.current_org() AND (SELECT public.is_member(public.current_org())) IS NOT NULL)
  WITH CHECK (org_id = public.current_org() AND (SELECT public.is_member(public.current_org())) IS NOT NULL);

-- ===== 0016_membership_checked_once_bulk_reads.sql =====

-- The same change as 0015, on the other rules whose tables pages read in bulk: ask for the caller's membership once per
-- statement, not once per row. Each rule already requires org_id = current_org(), so the rows it allows are unchanged.
-- The rules on smaller tables are left as they are.

ALTER POLICY class_meetings_tenant ON public.class_meetings
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL))
  WITH CHECK ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL));

ALTER POLICY classes_tenant ON public.classes
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL))
  WITH CHECK ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL));

ALTER POLICY enrolments_tenant ON public.enrolments
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL))
  WITH CHECK ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL));

ALTER POLICY household_members_tenant ON public.household_members
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL))
  WITH CHECK ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL));

ALTER POLICY households_tenant ON public.households
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL))
  WITH CHECK ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL));

ALTER POLICY meeting_participants_tenant ON public.meeting_participants
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL) AND ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL))
  WITH CHECK ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL) AND ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL));

ALTER POLICY members_read ON public.org_members
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL));

ALTER POLICY registration_form_sessions_tenant ON public.registration_form_sessions
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL) AND ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL))
  WITH CHECK ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL) AND ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL));

ALTER POLICY registration_form_versions_tenant ON public.registration_form_versions
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL) AND ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL))
  WITH CHECK ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL) AND ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL));

ALTER POLICY registration_forms_tenant ON public.registration_forms
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL) AND ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL))
  WITH CHECK ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL) AND ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL));

ALTER POLICY registrations_tenant ON public.registrations
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL) AND ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL))
  WITH CHECK ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL) AND ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL));

ALTER POLICY seat_holds_tenant ON public.seat_holds
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL) AND ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL))
  WITH CHECK ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL) AND ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL));

ALTER POLICY session_instructors_tenant ON public.session_instructors
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL))
  WITH CHECK ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL));

ALTER POLICY sessions_tenant ON public.sessions
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL))
  WITH CHECK ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL));
