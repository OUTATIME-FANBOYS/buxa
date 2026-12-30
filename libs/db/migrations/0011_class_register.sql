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
