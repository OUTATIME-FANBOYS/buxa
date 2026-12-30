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
