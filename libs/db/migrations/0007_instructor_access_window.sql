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
