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
