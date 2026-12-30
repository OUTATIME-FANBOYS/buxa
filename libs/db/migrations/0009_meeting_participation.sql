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
