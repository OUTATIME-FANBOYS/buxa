-- Scheduled participation: who is in each class meeting, and whether they attended.
--
-- An enrolment is what a person bought, placed in a series. A participant is where that person is scheduled: one row per person
-- per meeting. The meeting is a row of `sessions` (a dated run of a class). A later step renames the table; this step adds the
-- new tables alongside the existing ones and changes no reads, so the app keeps working unchanged.
--
-- Two rules live in the database, not the app:
--   * a participant row is refused when its meeting overlaps another meeting the same person is already in (unless the enrolment
--     was overridden, which the app records with a reason; enrolments.overridden is the audit);
--   * attendance can only be recorded for someone who is a participant of that meeting.

CREATE TABLE public.meeting_participants (
    org_id uuid NOT NULL,
    meeting_id uuid NOT NULL,
    person_id uuid NOT NULL,
    enrolment_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    PRIMARY KEY (org_id, meeting_id, person_id),
    CONSTRAINT meeting_participants_meeting_fk FOREIGN KEY (org_id, meeting_id)
        REFERENCES public.sessions (org_id, id) ON DELETE CASCADE,
    CONSTRAINT meeting_participants_person_fk FOREIGN KEY (org_id, person_id)
        REFERENCES public.people (org_id, id),
    CONSTRAINT meeting_participants_enrolment_fk FOREIGN KEY (org_id, enrolment_id)
        REFERENCES public.enrolments (org_id, id) ON DELETE CASCADE
);

CREATE INDEX meeting_participants_org_person_idx ON public.meeting_participants (org_id, person_id);
CREATE INDEX meeting_participants_org_enrolment_idx ON public.meeting_participants (org_id, enrolment_id);

-- Backfill: every enrolled child is a participant of every active meeting in the series they are enrolled in. Waitlisted and
-- cancelled enrolments are not scheduled. Done before the overlap rule exists, so an overlap that an admin already overrode
-- cannot stop the migration.
INSERT INTO public.meeting_participants (org_id, meeting_id, person_id, enrolment_id)
SELECT e.org_id, s.id, e.person_id, e.id
  FROM public.enrolments e
  JOIN public.sessions s ON s.org_id = e.org_id AND s.series_id = e.series_id AND s.status = 'active'
 WHERE e.status = 'enrolled';

CREATE FUNCTION public.meeting_participants_refuse_overlap() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.enrolments e
              WHERE e.org_id = NEW.org_id AND e.id = NEW.enrolment_id AND e.overridden) THEN
    RETURN NEW;
  END IF;

  -- Two inserts for the same person are serialised, so two concurrent enrolments cannot both pass the check.
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.org_id::text || ':' || NEW.person_id::text, 0));

  IF EXISTS (
    SELECT 1
      FROM public.meeting_participants other
      JOIN public.sessions theirs ON theirs.org_id = other.org_id AND theirs.id = other.meeting_id AND theirs.status = 'active'
      JOIN public.sessions mine ON mine.org_id = NEW.org_id AND mine.id = NEW.meeting_id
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

CREATE TRIGGER meeting_participants_overlap BEFORE INSERT OR UPDATE OF meeting_id, person_id ON public.meeting_participants
    FOR EACH ROW EXECUTE FUNCTION public.meeting_participants_refuse_overlap();

CREATE TABLE public.meeting_attendance (
    org_id uuid NOT NULL,
    meeting_id uuid NOT NULL,
    person_id uuid NOT NULL,
    status text NOT NULL,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL,
    recorded_by uuid,
    PRIMARY KEY (org_id, meeting_id, person_id),
    CONSTRAINT meeting_attendance_status_check CHECK (status IN ('present', 'absent', 'excused')),
    CONSTRAINT meeting_attendance_participant_fk FOREIGN KEY (org_id, meeting_id, person_id)
        REFERENCES public.meeting_participants (org_id, meeting_id, person_id) ON DELETE CASCADE,
    CONSTRAINT meeting_attendance_recorded_by_fkey FOREIGN KEY (recorded_by)
        REFERENCES public.users (id) ON DELETE SET NULL
);

CREATE INDEX meeting_attendance_recorded_by_idx ON public.meeting_attendance (recorded_by);

-- Row-level security, the same tenant rule every camp table uses.
ALTER TABLE public.meeting_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meeting_participants FORCE ROW LEVEL SECURITY;
ALTER TABLE public.meeting_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meeting_attendance FORCE ROW LEVEL SECURITY;

CREATE POLICY meeting_participants_tenant ON public.meeting_participants TO buxa_app
    USING (((org_id = public.current_org()) AND (public.is_member(org_id) IS NOT NULL)))
    WITH CHECK (((org_id = public.current_org()) AND (public.is_member(org_id) IS NOT NULL)));

CREATE POLICY meeting_attendance_tenant ON public.meeting_attendance TO buxa_app
    USING (((org_id = public.current_org()) AND (public.is_member(org_id) IS NOT NULL)))
    WITH CHECK (((org_id = public.current_org()) AND (public.is_member(org_id) IS NOT NULL)));

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.meeting_participants TO buxa_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.meeting_attendance TO buxa_app;
