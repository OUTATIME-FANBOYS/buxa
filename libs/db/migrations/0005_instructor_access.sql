-- Instructor read access, faster participant reads, and two duplicate indexes.
-- drop-approved: v0.7.0

-- ===== Instructor read access =====

-- An instructor is a viewer whose person holds the instructor role (docs/ROLES.md; isInstructorView in libs/domain). It reads the
-- records of the campers enrolled in the classes it teaches, its own, and its own children's. It reads no registration answers or
-- files. Every rule below is restrictive and starts with "not an instructor", so nobody else's reads change.

CREATE FUNCTION public.buxa_is_instructor() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.org_members m
      JOIN public.people p ON p.org_id = m.org_id AND p.user_id = m.user_id
      JOIN public.person_roles r ON r.org_id = p.org_id AND r.person_id = p.id AND r.role = 'instructor'
     WHERE m.org_id = public.current_org() AND m.user_id = public.current_user_id() AND m.role = 'viewer'
  )
$$;

-- The classes the instructor teaches: an active day of the class, inside the instructor's access dates.
CREATE FUNCTION public.buxa_instructor_class_ids() RETURNS uuid[]
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT COALESCE(array_agg(DISTINCT cd.class_id), '{}')
    FROM public.org_members m
    JOIN public.people p ON p.org_id = m.org_id AND p.user_id = m.user_id
    JOIN public.person_roles r ON r.org_id = p.org_id AND r.person_id = p.id AND r.role = 'instructor'
    JOIN public.class_day_instructors si ON si.org_id = p.org_id AND si.person_id = p.id
    JOIN public.class_days cd ON cd.org_id = si.org_id AND cd.id = si.class_day_id AND cd.status = 'active'
   WHERE m.org_id = public.current_org() AND m.user_id = public.current_user_id() AND m.role = 'viewer'
     AND public.buxa_assignment_open(m.org_id, cd.class_id, p.id)
$$;

-- The children the signed-in guardian may see: the set form of guardian_can_see_person, so a rule can ask once per statement.
CREATE FUNCTION public.buxa_guardian_child_ids() RETURNS uuid[]
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT COALESCE(array_agg(DISTINCT c.person_id), '{}')
    FROM public.guardian_logins gl
    JOIN public.people me ON me.org_id = gl.org_id AND me.id = gl.person_id AND me.archived_at IS NULL
    JOIN public.household_members g ON g.org_id = me.org_id AND g.person_id = me.id AND g.is_guardian
    JOIN public.household_members c ON c.org_id = g.org_id AND c.household_id = g.household_id AND NOT c.is_guardian
    JOIN public.people child ON child.org_id = c.org_id AND child.id = c.person_id AND child.archived_at IS NULL
   WHERE gl.org_id = public.current_org() AND gl.user_id = public.current_user_id() AND public.current_user_id() IS NOT NULL
$$;

-- The people whose records the instructor reads: itself, its own children, the campers enrolled in its classes, anyone with a
-- mark on one of those classes (the register keeps them after their place ends), and, only with the check-in option, the guardians
-- who may collect those campers (check-out names one).
CREATE FUNCTION public.buxa_instructor_person_ids() RETURNS uuid[]
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  WITH taught AS (
    SELECT public.buxa_instructor_class_ids() AS ids
  ), enrolled AS (
    SELECT e.person_id FROM public.enrolments e, taught
     WHERE e.org_id = public.current_org() AND e.class_id = ANY (taught.ids) AND e.status = 'enrolled'
  )
  SELECT COALESCE(array_agg(x.id), '{}')
    FROM (
      SELECT p.id FROM public.people p
       WHERE p.org_id = public.current_org() AND p.user_id = public.current_user_id()
      UNION
      SELECT gl.person_id FROM public.guardian_logins gl
       WHERE gl.org_id = public.current_org() AND gl.user_id = public.current_user_id()
      UNION
      SELECT unnest(public.buxa_guardian_child_ids())
      UNION
      SELECT person_id FROM enrolled
      UNION
      SELECT a.person_id FROM public.class_day_attendance a
        JOIN public.class_days cd ON cd.org_id = a.org_id AND cd.id = a.class_day_id
        CROSS JOIN taught
       WHERE a.org_id = public.current_org() AND cd.class_id = ANY (taught.ids)
      UNION
      SELECT g.person_id FROM public.household_members c
        JOIN public.household_members g
          ON g.org_id = c.org_id AND g.household_id = c.household_id AND g.is_guardian AND g.can_pickup
       WHERE c.org_id = public.current_org() AND c.person_id IN (SELECT person_id FROM enrolled)
         AND EXISTS (SELECT 1 FROM public.member_options o
                      WHERE o.org_id = public.current_org() AND o.user_id = public.current_user_id()
                        AND o.option_key = 'instructor.check_in_out')
    ) AS x
   WHERE public.current_user_id() IS NOT NULL
$$;

-- The above plus co-instructors of the instructor's classes, whose names the class screens show. Only for names and roles: their
-- other records stay hidden.
CREATE FUNCTION public.buxa_instructor_named_ids() RETURNS uuid[]
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT public.buxa_instructor_person_ids() || COALESCE(array_agg(DISTINCT si.person_id), '{}')
    FROM public.class_day_instructors si
    JOIN public.class_days cd ON cd.org_id = si.org_id AND cd.id = si.class_day_id
   WHERE si.org_id = public.current_org() AND public.current_user_id() IS NOT NULL
     AND cd.class_id = ANY (public.buxa_instructor_class_ids())
$$;

-- The days of the classes outside the instructor's access dates (buxa_closed_class_ids), for the participant rule below.
CREATE FUNCTION public.buxa_closed_class_day_ids() RETURNS uuid[]
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT COALESCE(array_agg(cd.id), '{}')
    FROM public.class_days cd
   WHERE cd.org_id = public.current_org() AND public.current_user_id() IS NOT NULL
     AND cd.class_id = ANY (public.buxa_closed_class_ids())
$$;

REVOKE ALL ON FUNCTION public.buxa_is_instructor() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.buxa_instructor_class_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.buxa_guardian_child_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.buxa_instructor_person_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.buxa_instructor_named_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.buxa_closed_class_day_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_is_instructor() TO buxa_app;
GRANT EXECUTE ON FUNCTION public.buxa_instructor_class_ids() TO buxa_app;
GRANT EXECUTE ON FUNCTION public.buxa_guardian_child_ids() TO buxa_app;
GRANT EXECUTE ON FUNCTION public.buxa_instructor_person_ids() TO buxa_app;
GRANT EXECUTE ON FUNCTION public.buxa_instructor_named_ids() TO buxa_app;
GRANT EXECUTE ON FUNCTION public.buxa_closed_class_day_ids() TO buxa_app;

DO $$
DECLARE
  r record;
  -- IN over unnest is a hashed lookup, built once per statement; ANY over an array would scan it for every row. The inner
  -- SELECT stops the planner from calling the function to estimate the array, which it would do on every query, by anyone.
  v_person constant text := 'person_id IN (SELECT unnest((SELECT public.buxa_instructor_person_ids())::uuid[]))';
  v_named constant text := 'IN (SELECT unnest((SELECT public.buxa_instructor_named_ids())::uuid[]))';
  v_child constant text := 'person_id = ANY ((SELECT public.buxa_guardian_child_ids())::uuid[])';
  v_class constant text := 'class_id = ANY ((SELECT public.buxa_instructor_class_ids())::uuid[])';
  -- Read through registration_classes' own rule, which leaves an instructor only its own children's rows.
  v_registration constant text := 'IN (SELECT rc.registration_id FROM public.registration_classes rc)';
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('people', 'id ' || v_named),
      ('person_roles', 'person_id ' || v_named),
      ('household_members', v_person),
      -- Read through household_members' rule: a household with no visible member is not visible.
      ('households', 'id IN (SELECT hm.household_id FROM public.household_members hm)'),
      ('memberships', v_person),
      ('check_ins', v_person),
      ('credentials', v_person),
      ('assignments', v_person),
      ('task_child_mentions', v_person),
      ('class_day_participants', v_person),
      ('class_day_attendance', v_person),
      -- Every place in the instructor's own classes too, so seat and waitlist counts stay right. Names follow the people rule.
      ('enrolments', v_person || ' OR ' || v_class),
      ('seat_holds', v_person || ' OR ' || v_class),
      ('waiver_signatures', 'camper_' || v_person),
      -- Answers, files, payments: none, apart from what a parent reads about its own child.
      ('registration_classes', v_child),
      ('session_purchases', v_child),
      ('registrations', 'id ' || v_registration),
      ('registration_sessions', 'registration_id ' || v_registration),
      ('registration_files', 'registration_id ' || v_registration)
    ) AS v(t, visible)
  LOOP
    EXECUTE format(
      'CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR SELECT TO buxa_app USING ((SELECT NOT public.buxa_is_instructor()) OR %s)',
      r.t || '_instructor_read', r.t, r.visible);
  END LOOP;
END $$;

-- ===== Participant reads check once per statement =====

-- Same rows as before. Both rules called a function, or ran a subquery, for every row.
ALTER POLICY class_day_participants_guardian_read ON public.class_day_participants
    USING (org_id = public.current_org() AND person_id = ANY ((SELECT public.buxa_guardian_child_ids())::uuid[]));
ALTER POLICY class_day_participants_instructor_window ON public.class_day_participants
    USING (class_day_id <> ALL ((SELECT public.buxa_closed_class_day_ids())::uuid[])
           OR person_id = ANY ((SELECT public.buxa_guardian_child_ids())::uuid[]));

-- Membership once per statement in every remaining rule. Each of these rules also requires org_id = current_org(), so asking
-- about the current camp gives the same answer as asking about the row's camp.
DO $$
DECLARE
  p record;
  v_old constant text := 'is_member(org_id)';
  v_new constant text := '(SELECT public.is_member(public.current_org()))';
BEGIN
  FOR p IN
    SELECT schemaname, tablename, policyname, qual, with_check FROM pg_policies
     WHERE schemaname = 'public' AND (qual LIKE '%' || v_old || '%' OR with_check LIKE '%' || v_old || '%')
  LOOP
    IF p.qual IS NOT NULL THEN
      EXECUTE format('ALTER POLICY %I ON %I.%I USING (%s)', p.policyname, p.schemaname, p.tablename, replace(p.qual, v_old, v_new));
    END IF;
    IF p.with_check IS NOT NULL THEN
      EXECUTE format('ALTER POLICY %I ON %I.%I WITH CHECK (%s)',
                     p.policyname, p.schemaname, p.tablename, replace(p.with_check, v_old, v_new));
    END IF;
  END LOOP;
END $$;

-- ===== Duplicate indexes =====

-- Each is the leading part of another index on the same table, which serves the same lookups and foreign keys.
DROP INDEX public.registration_classes_org_class_idx; -- registration_classes_org_id_class_id_series_id_fk_idx
DROP INDEX public.task_child_mentions_task_idx; -- task_child_mentions_task_person_key
