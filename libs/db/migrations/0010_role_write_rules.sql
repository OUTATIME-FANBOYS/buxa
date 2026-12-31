-- The database holds each role to what the app allows it (libs/domain/src/permissions.ts). The *_tenant policies ask only for a
-- current membership. These restrictive rules add, per command, who may write; which children's answers, files and payments are
-- readable; what a volunteer under 18 reads; and that an archived camp is read-only. SECURITY DEFINER functions are unaffected.

-- True while the current camp is not archived.
CREATE FUNCTION public.buxa_camp_open() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
  SELECT EXISTS (SELECT 1 FROM public.orgs o
                  WHERE o.id = public.current_org() AND o.archived_at IS NULL AND public.current_user_id() IS NOT NULL)
$$;

-- The children whose emergency contact this member may edit as their guardian: the same match as the app (the person linked to
-- the login, its family sign-in, or the person with the login's email).
CREATE FUNCTION public.buxa_contact_editable_ids() RETURNS uuid[]
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
  SELECT COALESCE(array_agg(DISTINCT c.person_id), '{}')
    FROM public.people me
    JOIN public.household_members g ON g.org_id = me.org_id AND g.person_id = me.id AND g.is_guardian
    JOIN public.household_members c ON c.org_id = g.org_id AND c.household_id = g.household_id AND NOT c.is_guardian
   WHERE me.org_id = public.current_org() AND public.is_member(me.org_id) IS NOT NULL
     AND (me.user_id = public.current_user_id()
          OR lower(btrim(me.email)) = (SELECT u.email FROM public.users u WHERE u.id = public.current_user_id())
          OR me.id IN (SELECT gl.person_id FROM public.guardian_logins gl
                        WHERE gl.org_id = me.org_id AND gl.user_id = public.current_user_id()))
$$;

REVOKE ALL ON FUNCTION public.buxa_camp_open() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.buxa_contact_editable_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_camp_open() TO buxa_app;
GRANT EXECUTE ON FUNCTION public.buxa_contact_editable_ids() TO buxa_app;

-- ===== Who may write =====

DO $$
DECLARE
  r record;
  cmd text;
  v_staff constant text := '(SELECT public.is_member(public.current_org())) IN (''staff'', ''admin'', ''owner'')';
  v_admin constant text := '(SELECT public.is_member(public.current_org())) IN (''admin'', ''owner'')';
  v_open constant text := '(SELECT public.buxa_camp_open())';
  v_volunteer constant text := '(SELECT public.buxa_volunteer_kind(public.current_org()))';
  -- Check-in and check-out: staff, an adult volunteer, or an instructor with the option, for the people it reads.
  v_desk text;
  v_using text;
  v_check text;
BEGIN
  v_desk := v_staff || ' OR ' || v_volunteer || ' = ''check_in'''
    || ' OR ((SELECT public.buxa_is_instructor())'
    || ' AND EXISTS (SELECT 1 FROM public.member_options o WHERE o.org_id = public.current_org()'
    || ' AND o.user_id = public.current_user_id() AND o.option_key = ''instructor.check_in_out'' AND o.enabled)'
    || ' AND person_id IN (SELECT unnest((SELECT public.buxa_instructor_person_ids())::uuid[])))';

  -- table, commands, the rows the command may touch (USING), the rows it may leave (WITH CHECK)
  FOR r IN
    SELECT * FROM (VALUES
      ('people', 'I', v_staff, v_staff),
      -- A guardian's update is held to the emergency contact by the trigger below.
      ('people', 'U', v_staff || ' OR id = ANY ((SELECT public.buxa_contact_editable_ids())::uuid[])', NULL),
      ('households', 'IU', v_staff, v_staff),
      ('household_members', 'IUD', v_staff, v_staff),
      ('person_roles', 'IUD', v_staff, v_staff),
      ('sessions', 'IUD', v_staff, v_staff),
      -- An instructor's update is held to the name and description of its own classes (trigger below).
      ('classes', 'ID', v_staff, v_staff),
      ('classes', 'U', v_staff || ' OR id = ANY ((SELECT public.buxa_instructor_class_ids())::uuid[])', NULL),
      ('class_days', 'ID', v_staff, v_staff),
      ('class_days', 'U', v_staff || ' OR class_id = ANY ((SELECT public.buxa_instructor_class_ids())::uuid[])', NULL),
      ('class_day_instructors', 'IUD', v_staff, v_staff),
      ('class_day_participants', 'IUD', v_staff, v_staff),
      ('class_instructor_windows', 'IUD', v_staff, v_staff),
      ('enrolments', 'IUD', v_staff, v_staff),
      ('memberships', 'IUD', v_staff, v_staff),
      ('registrations', 'IUD', v_staff, v_staff),
      ('registration_classes', 'IUD', v_staff, v_staff),
      ('registration_sessions', 'IUD', v_staff, v_staff),
      ('registration_files', 'IUD', v_staff, v_staff),
      ('session_purchases', 'IUD', v_staff, v_staff),
      -- Forms are an admin's (registration:manage). Staff still lock the form row when they take a registration.
      ('registration_forms', 'ID', v_admin, v_admin),
      ('registration_forms', 'U', v_staff, v_admin),
      ('registration_form_versions', 'IUD', v_admin, v_admin),
      ('registration_form_sessions', 'IUD', v_admin, v_admin),
      ('registration_form_files', 'IUD', v_admin, v_admin),
      ('groups', 'IUD', v_staff, v_staff),
      ('rooms', 'IUD', v_staff, v_staff),
      ('assignments', 'IUD', v_staff, v_staff),
      ('project_summaries', 'I', v_volunteer || ' IS NULL', v_volunteer || ' IS NULL'),
      ('proposals', 'I', v_volunteer || ' IS NULL', v_volunteer || ' IS NULL'),
      ('check_ins', 'I', v_desk, v_desk),
      ('check_ins', 'U', v_desk, v_desk)
    ) AS v(t, commands, rows_in, rows_out)
  LOOP
    v_using := r.rows_in;
    v_check := COALESCE(r.rows_out, r.rows_in);
    FOREACH cmd IN ARRAY regexp_split_to_array(r.commands, '') LOOP
      EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR %s TO buxa_app %s',
        r.t || '_role_' || lower(cmd), r.t,
        CASE cmd WHEN 'I' THEN 'INSERT' WHEN 'U' THEN 'UPDATE' ELSE 'DELETE' END,
        CASE cmd WHEN 'I' THEN format('WITH CHECK (%s)', v_check)
                 WHEN 'U' THEN format('USING (%s) WITH CHECK (%s)', v_using, v_check)
                 ELSE format('USING (%s)', v_using) END);
    END LOOP;
  END LOOP;

  -- ===== An archived camp is read-only =====

  -- Left writable: a person's own state (notifications, read marks, chats, calendar links), taking access away (revoking a
  -- link or device, the retention purge of deleted board items), and the audit log.
  FOR r IN
    SELECT * FROM (VALUES
      ('people', 'IU'), ('households', 'IU'), ('household_members', 'IUD'), ('person_roles', 'IUD'), ('sessions', 'IU'),
      ('classes', 'IU'), ('class_days', 'IU'), ('class_day_instructors', 'I'), ('class_instructor_windows', 'ID'),
      ('class_day_attendance', 'IUD'), ('enrolments', 'IU'), ('memberships', 'IU'), ('registrations', 'IU'),
      ('registration_classes', 'IU'), ('registration_sessions', 'I'), ('registration_files', 'I'), ('session_purchases', 'IU'),
      ('registration_forms', 'IU'), ('registration_form_versions', 'I'), ('registration_form_sessions', 'I'),
      ('registration_form_files', 'ID'), ('groups', 'IUD'), ('rooms', 'IUD'), ('assignments', 'IU'), ('check_ins', 'I'),
      ('seat_holds', 'I'), ('credentials', 'I'), ('waiver_versions', 'I'), ('camp_messages', 'I'), ('session_reminders', 'IU'),
      ('orgs', 'U'), ('camp_gates', 'I'), ('kiosk_links', 'I'), ('member_invites', 'I'), ('guardian_link_invites', 'I'), ('projects', 'IUD'), ('project_columns', 'IU'),
      ('project_members', 'IU'), ('project_invites', 'I'), ('project_activity', 'I'), ('project_summaries', 'I'),
      ('tasks', 'IU'), ('subtasks', 'IU'), ('task_comments', 'I'), ('task_child_mentions', 'I'), ('proposals', 'IU')
    ) AS v(t, commands)
  LOOP
    FOREACH cmd IN ARRAY regexp_split_to_array(r.commands, '') LOOP
      EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR %s TO buxa_app %s',
        r.t || '_archived_' || lower(cmd), r.t,
        CASE cmd WHEN 'I' THEN 'INSERT' WHEN 'U' THEN 'UPDATE' ELSE 'DELETE' END,
        CASE cmd WHEN 'I' THEN format('WITH CHECK (%s)', v_open)
                 WHEN 'U' THEN format('USING (%s) WITH CHECK (%s)', v_open, v_open)
                 ELSE format('USING (%s)', v_open) END);
    END LOOP;
  END LOOP;
END $$;

-- The scheduled jobs still close what was left open in an archived camp: an open visit, and an expired seat hold.
CREATE POLICY check_ins_archived_u ON check_ins AS RESTRICTIVE FOR UPDATE TO buxa_app
  USING ((SELECT buxa_camp_open()) OR checked_out_at IS NULL)
  WITH CHECK ((SELECT buxa_camp_open()) OR checked_out_at IS NOT NULL);
CREATE POLICY seat_holds_archived_u ON seat_holds AS RESTRICTIVE FOR UPDATE TO buxa_app
  USING ((SELECT buxa_camp_open()) OR released_at IS NULL)
  WITH CHECK ((SELECT buxa_camp_open()) OR released_at IS NOT NULL);
CREATE POLICY seat_holds_role_i ON seat_holds AS RESTRICTIVE FOR INSERT TO buxa_app
  WITH CHECK ((SELECT is_member(current_org())) IN ('staff', 'admin', 'owner'));
CREATE POLICY seat_holds_role_u ON seat_holds AS RESTRICTIVE FOR UPDATE TO buxa_app
  USING ((SELECT is_member(current_org())) IN ('staff', 'admin', 'owner'))
  WITH CHECK ((SELECT is_member(current_org())) IN ('staff', 'admin', 'owner'));

-- ===== Columns a non-staff update may change =====

-- The policies above admit the row. This holds it to the named columns. Not SECURITY DEFINER, so privileged functions pass.
-- A generated column is named too: it is not computed yet in a BEFORE trigger.
CREATE FUNCTION public.buxa_staff_only_columns() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
  IF current_user = 'buxa_app'
     AND COALESCE(public.is_member(OLD.org_id) NOT IN ('staff', 'admin', 'owner'), true)
     AND to_jsonb(NEW) - TG_ARGV IS DISTINCT FROM to_jsonb(OLD) - TG_ARGV THEN
    RAISE EXCEPTION 'Only staff can change these fields' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER people_staff_only_columns BEFORE UPDATE ON people FOR EACH ROW
  EXECUTE FUNCTION public.buxa_staff_only_columns('emergency_contact_name', 'emergency_contact_phone', 'emergency_contact_relationship');
CREATE TRIGGER classes_staff_only_columns BEFORE UPDATE ON classes FOR EACH ROW
  EXECUTE FUNCTION public.buxa_staff_only_columns('name', 'description');
CREATE TRIGGER class_days_staff_only_columns BEFORE UPDATE ON class_days FOR EACH ROW
  EXECUTE FUNCTION public.buxa_staff_only_columns('name', 'description', 'dates_outside_session', 'location_key');

-- Authorising pickup is its own permission (people:authorise_pickup): admins and the owner.
CREATE FUNCTION public.buxa_pickup_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
  IF current_user = 'buxa_app' AND NEW.can_pickup
     AND (TG_OP = 'INSERT' OR NOT OLD.can_pickup)
     AND COALESCE(public.is_member(NEW.org_id) NOT IN ('admin', 'owner'), true) THEN
    RAISE EXCEPTION 'Only an admin or the owner can authorise pickup' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER household_members_pickup_guard BEFORE INSERT OR UPDATE ON household_members FOR EACH ROW
  EXECUTE FUNCTION public.buxa_pickup_guard();

-- ===== Answers, documents and payments: staff and above, and a guardian for its own child =====

DO $$
DECLARE
  r record;
  v_staff constant text := '(SELECT public.is_member(public.current_org())) IN (''staff'', ''admin'', ''owner'')';
  -- Read through registration_classes' own rule, which leaves anyone below staff only its own children's rows.
  v_own constant text := 'registration_id IN (SELECT rc.registration_id FROM public.registration_classes rc)';
  v_child constant text := 'person_id = ANY ((SELECT public.buxa_guardian_child_ids())::uuid[])';
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('registration_classes', v_child),
      ('session_purchases', v_child),
      ('registrations', 'id IN (SELECT rc.registration_id FROM public.registration_classes rc)'),
      ('registration_sessions', v_own),
      ('registration_files', v_own)
    ) AS v(t, own)
  LOOP
    EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR SELECT TO buxa_app USING (%s OR %s)',
      r.t || '_role_read', r.t, v_staff, r.own);
  END LOOP;
END $$;

-- ===== A volunteer under 18 reads no other person =====

-- The app shows such a volunteer no people at all (docs/ROLES.md). It keeps its own record and its own children's.
CREATE POLICY people_minor_volunteer_read ON people AS RESTRICTIVE FOR SELECT TO buxa_app
  USING ((SELECT buxa_volunteer_kind(current_org())) IS DISTINCT FROM 'no_check_in'
         OR user_id = current_user_id()
         OR id = ANY ((SELECT buxa_guardian_child_ids())::uuid[]));

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['person_roles', 'household_members', 'memberships', 'enrolments', 'check_ins', 'credentials',
                           'assignments', 'class_day_instructors'] LOOP
    EXECUTE format(
      'CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR SELECT TO buxa_app
         USING ((SELECT public.buxa_volunteer_kind(public.current_org())) IS DISTINCT FROM ''no_check_in''
                OR person_id IN (SELECT p.id FROM public.people p))',
      t || '_minor_volunteer_read', t);
  END LOOP;
END $$;

CREATE POLICY households_minor_volunteer_read ON households AS RESTRICTIVE FOR SELECT TO buxa_app
  USING ((SELECT buxa_volunteer_kind(current_org())) IS DISTINCT FROM 'no_check_in'
         OR id IN (SELECT hm.household_id FROM public.household_members hm));
