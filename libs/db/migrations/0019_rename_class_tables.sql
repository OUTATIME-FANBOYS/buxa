-- Rename the class tables to the model (issue #497). The names swap, so the order matters:
--   sessions       -> class_meetings   (one dated occurrence of a class)
--   classes        -> sessions         (the program a camp sells, with price and dates)
--   class_series   -> classes          (one teacher's class, with weekdays)
-- Columns that point at a renamed table follow it:
--   class_meetings.class_id (the program) -> session_id, and series_id (the class) -> class_id
--   classes.class_id (the program)        -> session_id
--   enrolments, seat_holds and session_instructors: session_id (a dated occurrence) -> class_meeting_id
--   registration_classes: class_id (a dated occurrence) -> class_meeting_id
--   enrolments, seat_holds and registration_classes: series_id (the class) -> class_id
-- Constraints, indexes, triggers and the three tenant policies take the new table name as their prefix. Functions keep their
-- names and signatures (CREATE OR REPLACE cannot rename parameters), and their bodies are rewritten below.
-- No compatibility views: the old name "sessions" is reused by the program table, so a view with that name cannot exist.
-- Everything here is a rename or a body replacement, so no DROP is needed.

ALTER TABLE public.sessions RENAME TO class_meetings;
ALTER TABLE public.classes RENAME TO sessions;
ALTER TABLE public.class_series RENAME TO classes;

ALTER TABLE public.class_meetings RENAME COLUMN class_id TO session_id;
ALTER TABLE public.class_meetings RENAME COLUMN series_id TO class_id;
ALTER TABLE public.classes RENAME COLUMN class_id TO session_id;

ALTER TABLE public.enrolments RENAME COLUMN session_id TO class_meeting_id;
ALTER TABLE public.enrolments RENAME COLUMN series_id TO class_id;
ALTER TABLE public.seat_holds RENAME COLUMN session_id TO class_meeting_id;
ALTER TABLE public.seat_holds RENAME COLUMN series_id TO class_id;
ALTER TABLE public.registration_classes RENAME COLUMN class_id TO class_meeting_id;
ALTER TABLE public.registration_classes RENAME COLUMN series_id TO class_id;
ALTER TABLE public.session_instructors RENAME COLUMN session_id TO class_meeting_id;

ALTER POLICY sessions_tenant ON public.class_meetings RENAME TO class_meetings_tenant;
ALTER POLICY classes_tenant ON public.sessions RENAME TO sessions_tenant;
ALTER POLICY class_series_tenant ON public.classes RENAME TO classes_tenant;

-- Constraints, indexes and triggers: the old table's prefix becomes the new one. Each step frees the name the next step needs.
-- Old sessions -> class_meetings.
ALTER TABLE public.class_meetings RENAME CONSTRAINT sessions_age_max_check TO class_meetings_age_max_check;
ALTER TABLE public.class_meetings RENAME CONSTRAINT sessions_age_min_check TO class_meetings_age_min_check;
ALTER TABLE public.class_meetings RENAME CONSTRAINT sessions_ages_order TO class_meetings_ages_order;
ALTER TABLE public.class_meetings RENAME CONSTRAINT sessions_cancel_reason_check TO class_meetings_cancel_reason_check;
ALTER TABLE public.class_meetings RENAME CONSTRAINT sessions_capacity_check TO class_meetings_capacity_check;
ALTER TABLE public.class_meetings RENAME CONSTRAINT sessions_check TO class_meetings_check;
ALTER TABLE public.class_meetings RENAME CONSTRAINT sessions_external_key_check TO class_meetings_external_key_check;
ALTER TABLE public.class_meetings RENAME CONSTRAINT sessions_location_check TO class_meetings_location_check;
ALTER TABLE public.class_meetings RENAME CONSTRAINT sessions_location_overlap TO class_meetings_location_overlap;
ALTER TABLE public.class_meetings RENAME CONSTRAINT sessions_name_check TO class_meetings_name_check;
ALTER TABLE public.class_meetings RENAME CONSTRAINT sessions_org_id_class_id_fkey TO class_meetings_org_id_session_id_fkey;
ALTER TABLE public.class_meetings RENAME CONSTRAINT sessions_org_id_fkey TO class_meetings_org_id_fkey;
ALTER TABLE public.class_meetings RENAME CONSTRAINT sessions_org_id_id_key TO class_meetings_org_id_id_key;
ALTER TABLE public.class_meetings RENAME CONSTRAINT sessions_org_id_series_id_key TO class_meetings_org_id_class_id_key;
ALTER TABLE public.class_meetings RENAME CONSTRAINT sessions_pkey TO class_meetings_pkey;
ALTER TABLE public.class_meetings RENAME CONSTRAINT sessions_ratio_both TO class_meetings_ratio_both;
ALTER TABLE public.class_meetings RENAME CONSTRAINT sessions_ratio_campers_check TO class_meetings_ratio_campers_check;
ALTER TABLE public.class_meetings RENAME CONSTRAINT sessions_ratio_instructors_check TO class_meetings_ratio_instructors_check;
ALTER TABLE public.class_meetings RENAME CONSTRAINT sessions_series_fk TO class_meetings_class_fk;
ALTER TABLE public.class_meetings RENAME CONSTRAINT sessions_status_check TO class_meetings_status_check;
ALTER TABLE public.class_meetings RENAME CONSTRAINT sessions_status_shape TO class_meetings_status_shape;
ALTER INDEX public.sessions_org_class_idx RENAME TO class_meetings_org_session_idx;
ALTER INDEX public.sessions_org_external_key_idx RENAME TO class_meetings_org_external_key_idx;
ALTER INDEX public.sessions_org_series_idx RENAME TO class_meetings_org_class_idx;
ALTER INDEX public.sessions_org_time_idx RENAME TO class_meetings_org_time_idx;
ALTER INDEX public.sessions_org_id_series_id_class_id_fk_idx RENAME TO class_meetings_org_id_class_id_fk_idx;
ALTER TRIGGER sessions_capacity_floor ON public.class_meetings RENAME TO class_meetings_capacity_floor;
ALTER TRIGGER sessions_fill_from_session ON public.class_meetings RENAME TO class_meetings_fill_from_session;
ALTER TRIGGER sessions_make_series_for_legacy_insert ON public.class_meetings RENAME TO class_meetings_make_class_for_legacy_insert;
ALTER TRIGGER sessions_widen_session_dates ON public.class_meetings RENAME TO class_meetings_widen_session_dates;

-- Old classes -> sessions.
ALTER TABLE public.sessions RENAME CONSTRAINT classes_age_max_check TO sessions_age_max_check;
ALTER TABLE public.sessions RENAME CONSTRAINT classes_age_min_check TO sessions_age_min_check;
ALTER TABLE public.sessions RENAME CONSTRAINT classes_check TO sessions_check;
ALTER TABLE public.sessions RENAME CONSTRAINT classes_dates_both TO sessions_dates_both;
ALTER TABLE public.sessions RENAME CONSTRAINT classes_dates_order TO sessions_dates_order;
ALTER TABLE public.sessions RENAME CONSTRAINT classes_default_capacity_check TO sessions_default_capacity_check;
ALTER TABLE public.sessions RENAME CONSTRAINT classes_description_check TO sessions_description_check;
ALTER TABLE public.sessions RENAME CONSTRAINT classes_discount_amount_range TO sessions_discount_amount_range;
ALTER TABLE public.sessions RENAME CONSTRAINT classes_discount_needs_price TO sessions_discount_needs_price;
ALTER TABLE public.sessions RENAME CONSTRAINT classes_discount_percentage_range TO sessions_discount_percentage_range;
ALTER TABLE public.sessions RENAME CONSTRAINT classes_discount_shape TO sessions_discount_shape;
ALTER TABLE public.sessions RENAME CONSTRAINT classes_discount_type_check TO sessions_discount_type_check;
ALTER TABLE public.sessions RENAME CONSTRAINT classes_discount_until_before_start TO sessions_discount_until_before_start;
ALTER TABLE public.sessions RENAME CONSTRAINT classes_name_check TO sessions_name_check;
ALTER TABLE public.sessions RENAME CONSTRAINT classes_org_id_fkey TO sessions_org_id_fkey;
ALTER TABLE public.sessions RENAME CONSTRAINT classes_org_id_id_key TO sessions_org_id_id_key;
ALTER TABLE public.sessions RENAME CONSTRAINT classes_pkey TO sessions_pkey;
ALTER TABLE public.sessions RENAME CONSTRAINT classes_price_currency_check TO sessions_price_currency_check;
ALTER TABLE public.sessions RENAME CONSTRAINT classes_price_minor_check TO sessions_price_minor_check;
ALTER TABLE public.sessions RENAME CONSTRAINT classes_price_shape TO sessions_price_shape;
ALTER TABLE public.sessions RENAME CONSTRAINT classes_ratio_both TO sessions_ratio_both;
ALTER TABLE public.sessions RENAME CONSTRAINT classes_ratio_campers_check TO sessions_ratio_campers_check;
ALTER TABLE public.sessions RENAME CONSTRAINT classes_ratio_instructors_check TO sessions_ratio_instructors_check;
ALTER TABLE public.sessions RENAME CONSTRAINT classes_status_check TO sessions_status_check;
ALTER INDEX public.classes_org_name_idx RENAME TO sessions_org_name_idx;
ALTER INDEX public.classes_org_name_normal_key RENAME TO sessions_org_name_normal_key;
ALTER INDEX public.classes_org_status_idx RENAME TO sessions_org_status_idx;
ALTER TRIGGER classes_refuse_delete_with_classes ON public.sessions RENAME TO sessions_refuse_delete_with_sessions;

-- Old class_series -> classes.
ALTER TABLE public.classes RENAME CONSTRAINT class_series_age_max_check TO classes_age_max_check;
ALTER TABLE public.classes RENAME CONSTRAINT class_series_age_min_check TO classes_age_min_check;
ALTER TABLE public.classes RENAME CONSTRAINT class_series_ages_order TO classes_ages_order;
ALTER TABLE public.classes RENAME CONSTRAINT class_series_capacity_check TO classes_capacity_check;
ALTER TABLE public.classes RENAME CONSTRAINT class_series_location_check TO classes_location_check;
ALTER TABLE public.classes RENAME CONSTRAINT class_series_name_check TO classes_name_check;
ALTER TABLE public.classes RENAME CONSTRAINT class_series_org_id_class_id_fkey TO classes_org_id_session_id_fkey;
ALTER TABLE public.classes RENAME CONSTRAINT class_series_org_id_fkey TO classes_org_id_fkey;
ALTER TABLE public.classes RENAME CONSTRAINT class_series_org_id_id_class_id_key TO classes_org_id_id_session_id_key;
ALTER TABLE public.classes RENAME CONSTRAINT class_series_org_id_id_key TO classes_org_id_id_key;
ALTER TABLE public.classes RENAME CONSTRAINT class_series_pkey TO classes_pkey;
ALTER TABLE public.classes RENAME CONSTRAINT class_series_times TO classes_times;
ALTER TABLE public.classes RENAME CONSTRAINT class_series_weekdays_check TO classes_weekdays_check;
ALTER INDEX public.class_series_org_id_class_id_fk_idx RENAME TO classes_org_id_session_id_fk_idx;
ALTER TRIGGER class_series_capacity_floor ON public.classes RENAME TO classes_capacity_floor;

-- Function bodies. Signatures are unchanged; the bodies use the new table and column names.

CREATE OR REPLACE FUNCTION public.buxa_booked_today(p_org uuid, p_household uuid)
 RETURNS TABLE(person_id uuid, given_name text, family_name text, session_id uuid, session_name text, on_site boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT DISTINCT p.id, p.given_name, p.family_name, c.id, c.name,
         EXISTS (SELECT 1 FROM check_ins ci WHERE ci.org_id = p.org_id AND ci.person_id = p.id AND ci.checked_out_at IS NULL)
    FROM household_members hm
    JOIN people p ON p.org_id = hm.org_id AND p.id = hm.person_id AND p.archived_at IS NULL
    JOIN enrolments e ON e.org_id = p.org_id AND e.person_id = p.id AND e.status = 'enrolled'
    JOIN class_meetings s ON s.org_id = e.org_id AND s.id = e.class_meeting_id
                   AND s.status = 'active' AND NOT s.dates_outside_session
    JOIN sessions c ON c.org_id = s.org_id AND c.id = s.session_id AND c.status = 'live' AND c.archived_at IS NULL
    JOIN orgs o ON o.id = hm.org_id
   WHERE hm.org_id = p_org AND hm.household_id = p_household
     AND (s.starts_at AT TIME ZONE o.timezone)::date = (now() AT TIME ZONE o.timezone)::date;
$function$

;

CREATE OR REPLACE FUNCTION public.buxa_calendar_feed_classes(p_hash bytea)
 RETURNS TABLE(id uuid, class_name text, starts_at timestamp with time zone, ends_at timestamp with time zone, location text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT s.id, s.name, s.starts_at, s.ends_at, s.location
    FROM calendar_tokens t
    JOIN orgs o ON o.id = t.org_id AND o.archived_at IS NULL
    JOIN class_meetings s ON s.org_id = t.org_id
   WHERE t.token_hash = p_hash
     AND t.user_id IS NULL
     AND s.status = 'active'
   ORDER BY s.starts_at, s.id;
$function$

;

CREATE OR REPLACE FUNCTION public.buxa_delete_class_v2(p_org_id uuid, p_class_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_series_id uuid;
BEGIN
  IF is_member(p_org_id) IS NULL OR is_member(p_org_id) NOT IN ('staff', 'admin', 'owner') THEN
    RAISE EXCEPTION 'Not allowed to manage classes' USING ERRCODE = '42501';
  END IF;
  SELECT class_id INTO v_series_id FROM class_meetings WHERE id = p_class_id AND org_id = p_org_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Class not found' USING ERRCODE = 'P0002';
  END IF;
  IF EXISTS (SELECT 1 FROM enrolments WHERE org_id = p_org_id AND class_id = v_series_id)
     OR EXISTS (SELECT 1 FROM seat_holds WHERE org_id = p_org_id AND class_id = v_series_id)
     OR EXISTS (SELECT 1 FROM registration_classes WHERE org_id = p_org_id AND class_id = v_series_id) THEN
    RAISE EXCEPTION 'The class has enrolments' USING ERRCODE = '23503', CONSTRAINT = 'sessions_has_enrolments';
  END IF;
  DELETE FROM class_meetings WHERE id = p_class_id AND org_id = p_org_id;
END $function$

;

CREATE OR REPLACE FUNCTION public.buxa_delete_draft_session_v1(p_org_id uuid, p_session_id uuid)
 RETURNS TABLE(deleted_class_id uuid, deleted_class_name text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  current_status text;
BEGIN
  IF is_member(p_org_id) IS NULL OR is_member(p_org_id) NOT IN ('admin', 'owner') THEN
    RAISE EXCEPTION 'Not allowed to delete a session with its classes' USING ERRCODE = '42501';
  END IF;
  SELECT c.status INTO current_status FROM sessions c WHERE c.id = p_session_id AND c.org_id = p_org_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Session not found' USING ERRCODE = 'P0002';
  END IF;
  IF current_status <> 'draft' THEN
    RAISE EXCEPTION 'Only a draft session can be deleted with everything under it'
      USING ERRCODE = '23503', CONSTRAINT = 'session_not_draft';
  END IF;
  IF EXISTS (
       SELECT 1 FROM class_meetings s
        WHERE s.org_id = p_org_id AND s.session_id = p_session_id
          AND (EXISTS (SELECT 1 FROM enrolments e WHERE e.class_meeting_id = s.id)
            OR EXISTS (SELECT 1 FROM seat_holds h WHERE h.class_meeting_id = s.id)
            OR EXISTS (SELECT 1 FROM registration_classes rc WHERE rc.class_meeting_id = s.id))
     )
     OR EXISTS (SELECT 1 FROM registration_sessions rs WHERE rs.org_id = p_org_id AND rs.session_id = p_session_id)
     OR EXISTS (SELECT 1 FROM check_ins ci WHERE ci.org_id = p_org_id AND ci.session_id = p_session_id)
     OR EXISTS (SELECT 1 FROM memberships m WHERE m.org_id = p_org_id AND m.session_id = p_session_id)
  THEN
    RAISE EXCEPTION 'This session has enrolments, archive it instead'
      USING ERRCODE = '23503', CONSTRAINT = 'session_has_enrolments';
  END IF;

  -- The classes go first (the 0035 trigger refuses a session that still has any). Deleting the session then removes its groups,
  -- rooms, assignments, instructor links and form links, which all cascade from it.
  RETURN QUERY
    DELETE FROM class_meetings AS s
     WHERE s.org_id = p_org_id AND s.session_id = p_session_id
     RETURNING s.id, s.name;
  DELETE FROM sessions AS c WHERE c.id = p_session_id AND c.org_id = p_org_id;
END $function$

;

CREATE OR REPLACE FUNCTION public.buxa_delete_occurrences_v1(p_org_id uuid, p_series_id uuid, p_occurrence_ids uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF is_member(p_org_id) IS NULL OR is_member(p_org_id) NOT IN ('staff', 'admin', 'owner') THEN
    RAISE EXCEPTION 'Not allowed to manage classes' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM classes WHERE id = p_series_id AND org_id = p_org_id) THEN
    RAISE EXCEPTION 'Class not found' USING ERRCODE = 'P0002';
  END IF;
  IF EXISTS (SELECT 1 FROM enrolments WHERE class_id = p_series_id AND org_id = p_org_id AND status <> 'cancelled')
     OR EXISTS (SELECT 1 FROM seat_holds WHERE class_id = p_series_id AND org_id = p_org_id
                  AND released_at IS NULL AND expires_at > now())
     OR EXISTS (SELECT 1 FROM registration_classes rc
                  JOIN registrations r ON r.id = rc.registration_id AND r.org_id = rc.org_id
                 WHERE rc.class_id = p_series_id AND rc.org_id = p_org_id AND r.status <> 'withdrawn') THEN
    RAISE EXCEPTION 'The class has enrolments' USING ERRCODE = '23503', CONSTRAINT = 'sessions_has_enrolments';
  END IF;
  DELETE FROM class_meetings WHERE id = ANY (p_occurrence_ids) AND class_id = p_series_id AND org_id = p_org_id;
END $function$

;

CREATE OR REPLACE FUNCTION public.buxa_delete_series_v1(p_org_id uuid, p_series_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF is_member(p_org_id) IS NULL OR is_member(p_org_id) NOT IN ('staff', 'admin', 'owner') THEN
    RAISE EXCEPTION 'Not allowed to manage classes' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM classes WHERE id = p_series_id AND org_id = p_org_id) THEN
    RAISE EXCEPTION 'Class not found' USING ERRCODE = 'P0002';
  END IF;
  IF EXISTS (SELECT 1 FROM enrolments WHERE class_id = p_series_id AND org_id = p_org_id)
     OR EXISTS (SELECT 1 FROM seat_holds WHERE class_id = p_series_id AND org_id = p_org_id)
     OR EXISTS (SELECT 1 FROM registration_classes WHERE class_id = p_series_id AND org_id = p_org_id) THEN
    RAISE EXCEPTION 'The class has enrolments' USING ERRCODE = '23503', CONSTRAINT = 'sessions_has_enrolments';
  END IF;
  DELETE FROM class_meetings WHERE class_id = p_series_id AND org_id = p_org_id;
  DELETE FROM classes WHERE id = p_series_id AND org_id = p_org_id;
END $function$

;

CREATE OR REPLACE FUNCTION public.buxa_delete_session_v2(p_org_id uuid, p_session_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF is_member(p_org_id) IS NULL OR is_member(p_org_id) NOT IN ('staff', 'admin', 'owner') THEN
    RAISE EXCEPTION 'Not allowed to manage classes' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM sessions WHERE id = p_session_id AND org_id = p_org_id) THEN
    RAISE EXCEPTION 'Session not found' USING ERRCODE = 'P0002';
  END IF;
  DELETE FROM sessions WHERE id = p_session_id AND org_id = p_org_id;
END $function$

;

CREATE OR REPLACE FUNCTION public.buxa_delete_session_with_classes_v1(p_org_id uuid, p_session_id uuid)
 RETURNS TABLE(deleted_class_id uuid, deleted_class_name text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF is_member(p_org_id) IS NULL OR is_member(p_org_id) NOT IN ('admin', 'owner') THEN
    RAISE EXCEPTION 'Not allowed to delete a session with its classes' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM sessions c WHERE c.id = p_session_id AND c.org_id = p_org_id) THEN
    RAISE EXCEPTION 'Session not found' USING ERRCODE = 'P0002';
  END IF;
  IF EXISTS (
       SELECT 1 FROM class_meetings s
        WHERE s.org_id = p_org_id AND s.session_id = p_session_id
          AND (EXISTS (SELECT 1 FROM enrolments e WHERE e.class_meeting_id = s.id)
            OR EXISTS (SELECT 1 FROM seat_holds h WHERE h.class_meeting_id = s.id)
            OR EXISTS (SELECT 1 FROM registration_classes rc WHERE rc.class_meeting_id = s.id))
     )
     OR EXISTS (SELECT 1 FROM registration_sessions rs WHERE rs.org_id = p_org_id AND rs.session_id = p_session_id)
     OR EXISTS (SELECT 1 FROM check_ins ci WHERE ci.org_id = p_org_id AND ci.session_id = p_session_id)
     OR EXISTS (SELECT 1 FROM memberships m WHERE m.org_id = p_org_id AND m.session_id = p_session_id)
  THEN
    RAISE EXCEPTION 'This session has enrolments, archive it instead'
      USING ERRCODE = '23503', CONSTRAINT = 'session_has_enrolments';
  END IF;

  -- The classes go first (the rows of `sessions`). Then the session (the row of `classes`), which the 0035 trigger lets through
  -- because no class is left.
  RETURN QUERY
    DELETE FROM class_meetings AS s
     WHERE s.org_id = p_org_id AND s.session_id = p_session_id
     RETURNING s.id, s.name;
  DELETE FROM sessions AS c WHERE c.id = p_session_id AND c.org_id = p_org_id;
END $function$

;

CREATE OR REPLACE FUNCTION public.buxa_gate_issue_device_v1(p_code_id uuid, p_household uuid, p_token_hash bytea)
 RETURNS TABLE(device_id uuid, expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_org uuid := current_org();
  v_season timestamptz;
  v_expires timestamptz;
  v_id uuid;
BEGIN
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'No camp is set for this request' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM 1 FROM gate_verification_codes c
   WHERE c.id = p_code_id AND c.org_id = v_org AND c.household_id = p_household AND c.purpose = 'gate'
     AND c.verified AND NOT c.device_issued AND c.used_at > now() - interval '5 minutes'
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No verified code for this device' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT max(s.ends_at) INTO v_season FROM class_meetings s WHERE s.org_id = v_org;
  v_expires := CASE WHEN v_season IS NOT NULL AND v_season > now() THEN v_season ELSE now() + interval '180 days' END;

  INSERT INTO device_tokens (org_id, household_id, token_hash, expires_at)
  VALUES (v_org, p_household, p_token_hash, v_expires)
  RETURNING id INTO v_id;

  UPDATE gate_verification_codes SET device_issued = true WHERE id = p_code_id;

  INSERT INTO audit_log (org_id, actor_id, action, entity, entity_id, data)
  VALUES (v_org, NULL, 'gate.device_issue', 'device', v_id::text, jsonb_build_object('householdId', p_household));

  device_id := v_id;
  expires_at := v_expires;
  RETURN NEXT;
END $function$

;

CREATE OR REPLACE FUNCTION public.buxa_public_classes(p_slug text, p_session_id uuid, p_from timestamp with time zone)
 RETURNS TABLE(class_name text, age_min integer, age_max integer, location text, starts_at timestamp with time zone, ends_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT s.name, s.age_min, s.age_max, s.location, s.starts_at, s.ends_at
    FROM class_meetings s
    JOIN sessions p ON p.id = s.session_id AND p.org_id = s.org_id
    JOIN orgs o ON o.id = p.org_id
   WHERE o.slug = p_slug AND o.archived_at IS NULL AND p.id = p_session_id AND p.is_public
     AND p.status = 'live' AND p.archived_at IS NULL
     AND s.ends_at >= p_from
   ORDER BY s.starts_at, s.id;
$function$

;

CREATE OR REPLACE FUNCTION public.buxa_public_classes_v2(p_slug text, p_session_id uuid, p_from timestamp with time zone)
 RETURNS TABLE(class_name text, age_min integer, age_max integer, location text, starts_at timestamp with time zone, ends_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT s.name, s.age_min, s.age_max, s.location, s.starts_at, s.ends_at
    FROM class_meetings s
    JOIN sessions p ON p.id = s.session_id AND p.org_id = s.org_id
    JOIN orgs o ON o.id = p.org_id
   WHERE o.slug = p_slug AND o.archived_at IS NULL AND p.id = p_session_id AND p.is_public
     AND p.status = 'live' AND p.archived_at IS NULL
     AND NOT s.dates_outside_session
     AND s.status = 'active'
     AND s.ends_at >= p_from
   ORDER BY s.starts_at, s.id;
$function$

;

CREATE OR REPLACE FUNCTION public.buxa_public_session(p_slug text, p_session_id uuid)
 RETURNS TABLE(camp_name text, camp_timezone text, session_name text, session_description text, starts_on date, ends_on date)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT o.name, o.timezone, p.name, p.description, p.starts_on, p.ends_on
    FROM sessions p JOIN orgs o ON o.id = p.org_id
   WHERE o.slug = p_slug AND o.archived_at IS NULL AND p.id = p_session_id AND p.is_public
     AND p.status = 'live' AND p.archived_at IS NULL;
$function$

;

CREATE OR REPLACE FUNCTION public.buxa_replace_class_instructors_v2(p_org_id uuid, p_class_id uuid, p_person_ids uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
  DELETE FROM session_instructors WHERE class_meeting_id = p_class_id AND org_id = p_org_id;
  INSERT INTO session_instructors (org_id, class_meeting_id, person_id)
    SELECT p_org_id, p_class_id, unnest(p_person_ids);
END $function$

;

CREATE OR REPLACE FUNCTION public.buxa_replace_form_sessions_v2(p_org_id uuid, p_form_id uuid, p_session_ids uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF is_member(p_org_id) IS NULL OR is_member(p_org_id) NOT IN ('admin', 'owner') THEN
    RAISE EXCEPTION 'Not allowed to manage registration' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM registration_forms WHERE id = p_form_id AND org_id = p_org_id) THEN
    RAISE EXCEPTION 'Registration form not found' USING ERRCODE = 'P0002';
  END IF;
  IF (SELECT count(*) FROM sessions WHERE org_id = p_org_id AND id = ANY (p_session_ids)) <> cardinality(p_session_ids) THEN
    RAISE EXCEPTION 'Session not found' USING ERRCODE = 'P0002';
  END IF;
  DELETE FROM registration_form_sessions WHERE form_id = p_form_id AND org_id = p_org_id;
  INSERT INTO registration_form_sessions (org_id, form_id, session_id)
    SELECT p_org_id, p_form_id, unnest(p_session_ids);
END $function$

;

CREATE OR REPLACE FUNCTION public.buxa_teacher_calendar_feed_classes(p_hash bytea)
 RETURNS TABLE(id uuid, class_name text, starts_at timestamp with time zone, ends_at timestamp with time zone, location text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT s.id, s.name, s.starts_at, s.ends_at, s.location
    FROM calendar_tokens t
    JOIN org_members m ON m.org_id = t.org_id AND m.user_id = t.user_id AND m.role = 'viewer'
    JOIN orgs o ON o.id = t.org_id AND o.archived_at IS NULL
    JOIN people p ON p.org_id = t.org_id AND p.user_id = t.user_id
    JOIN person_roles pr ON pr.org_id = p.org_id AND pr.person_id = p.id AND pr.role = 'instructor'
    JOIN session_instructors si ON si.org_id = p.org_id AND si.person_id = p.id
    JOIN class_meetings s ON s.org_id = si.org_id AND s.id = si.class_meeting_id
   WHERE t.token_hash = p_hash
     AND t.user_id IS NOT NULL
     AND s.status = 'active'
   ORDER BY s.starts_at, s.id;
$function$

;

CREATE OR REPLACE FUNCTION public.classes_refuse_delete_with_classes()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;
  IF EXISTS (SELECT 1 FROM class_meetings WHERE session_id = OLD.id) THEN
    RAISE EXCEPTION 'The session has classes' USING ERRCODE = '23503', CONSTRAINT = 'classes_has_classes';
  END IF;
  RETURN OLD;
END $function$

;

CREATE OR REPLACE FUNCTION public.enrolments_enforce_capacity()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  cap integer;
  taken integer;
BEGIN
  IF NEW.status <> 'enrolled' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'enrolled' AND OLD.class_id = NEW.class_id THEN RETURN NEW; END IF;
  SELECT capacity INTO cap FROM classes WHERE id = NEW.class_id FOR UPDATE;
  -- BEFORE trigger: the incoming row is not counted yet, so it is added here.
  taken := series_seats_taken(NEW.class_id);
  IF taken + 1 > cap THEN
    RAISE EXCEPTION 'session is full' USING ERRCODE = 'check_violation', CONSTRAINT = 'enrolments_capacity';
  END IF;
  RETURN NEW;
END $function$

;

CREATE OR REPLACE FUNCTION public.enrolments_refuse_series_overlap()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF NEW.status NOT IN ('enrolled', 'waitlisted') THEN RETURN NEW; END IF;
  -- An admin may override an overlap with a recorded reason (enrolments.overridden, checked by the app); the reason is the audit.
  IF NEW.overridden THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status IN ('enrolled', 'waitlisted')
     AND OLD.class_id = NEW.class_id AND OLD.person_id = NEW.person_id THEN
    RETURN NEW;
  END IF;
  IF EXISTS (
    SELECT 1
      FROM enrolments other
      JOIN class_meetings mine ON mine.org_id = NEW.org_id AND mine.class_id = NEW.class_id AND mine.status = 'active'
      JOIN class_meetings theirs ON theirs.org_id = other.org_id AND theirs.class_id = other.class_id AND theirs.status = 'active'
     WHERE other.org_id = NEW.org_id
       AND other.person_id = NEW.person_id
       AND other.id <> NEW.id
       AND other.class_id <> NEW.class_id
       AND other.status IN ('enrolled', 'waitlisted')
       AND tstzrange(mine.starts_at, mine.ends_at) && tstzrange(theirs.starts_at, theirs.ends_at)
  ) THEN
    RAISE EXCEPTION 'this child is already enrolled in a class that overlaps this one'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'enrolments_series_overlap';
  END IF;
  RETURN NEW;
END $function$

;

CREATE OR REPLACE FUNCTION public.fill_class_series_from_session()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF NEW.class_id IS NULL THEN
    SELECT s.class_id INTO NEW.class_id FROM class_meetings s WHERE s.org_id = NEW.org_id AND s.id = NEW.class_meeting_id;
    -- No such occurrence in this camp: a value that matches no series, so the composite key refuses the row (23503).
    IF NEW.class_id IS NULL THEN NEW.class_id := gen_random_uuid(); END IF;
  END IF;
  RETURN NEW;
END $function$

;

CREATE OR REPLACE FUNCTION public.fill_series_from_session()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF NEW.class_id IS NULL THEN
    SELECT s.class_id INTO NEW.class_id FROM class_meetings s WHERE s.org_id = NEW.org_id AND s.id = NEW.class_meeting_id;
    -- No such occurrence in this camp: a value that matches no series, so the composite key refuses the row (23503).
    IF NEW.class_id IS NULL THEN NEW.class_id := gen_random_uuid(); END IF;
  END IF;
  RETURN NEW;
END $function$

;

CREATE OR REPLACE FUNCTION public.meeting_participants_refuse_overlap()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
END $function$

;

CREATE OR REPLACE FUNCTION public.seat_holds_enforce_capacity()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  cap integer;
  taken integer;
BEGIN
  SELECT capacity INTO cap FROM classes WHERE id = NEW.class_id FOR UPDATE;
  taken := series_seats_taken(NEW.class_id);
  IF taken + 1 > cap THEN
    RAISE EXCEPTION 'session is full' USING ERRCODE = 'check_violation', CONSTRAINT = 'seat_holds_capacity';
  END IF;
  RETURN NEW;
END $function$

;

CREATE OR REPLACE FUNCTION public.seat_holds_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF OLD.released_at IS NOT NULL
     AND (NEW.released_at IS DISTINCT FROM OLD.released_at OR NEW.release_reason IS DISTINCT FROM OLD.release_reason) THEN
    RAISE EXCEPTION 'a released hold cannot be changed' USING ERRCODE = 'check_violation', CONSTRAINT = 'seat_holds_released_final';
  END IF;
  IF NEW.org_id IS DISTINCT FROM OLD.org_id
     OR NEW.class_meeting_id IS DISTINCT FROM OLD.class_meeting_id
     OR NEW.class_id IS DISTINCT FROM OLD.class_id
     OR NEW.household_id IS DISTINCT FROM OLD.household_id
     OR NEW.person_id IS DISTINCT FROM OLD.person_id
     OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'a hold keeps its class, household, child and expiry' USING ERRCODE = 'check_violation', CONSTRAINT = 'seat_holds_place_fixed';
  END IF;

  RETURN NEW;
END $function$

;

CREATE OR REPLACE FUNCTION public.series_seats_taken(p_series_id uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE
AS $function$
  SELECT ((SELECT count(*) FROM enrolments e WHERE e.class_id = p_series_id AND e.status = 'enrolled')
        + (SELECT count(*) FROM seat_holds h
            WHERE h.class_id = p_series_id AND h.released_at IS NULL AND h.expires_at > now()))::integer
$function$

;

CREATE OR REPLACE FUNCTION public.session_seats_taken(p_session_id uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE
AS $function$
  SELECT series_seats_taken(s.class_id) FROM class_meetings s WHERE s.id = p_session_id
$function$

;

CREATE OR REPLACE FUNCTION public.sessions_fill_from_session()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  parent_name text;
  parent_min integer;
  parent_max integer;
BEGIN
  IF NEW.name IS NOT NULL AND NEW.age_min IS NOT NULL AND NEW.age_max IS NOT NULL THEN RETURN NEW; END IF;
  SELECT c.name, c.age_min, c.age_max INTO parent_name, parent_min, parent_max FROM sessions c WHERE c.id = NEW.session_id;
  NEW.name := COALESCE(NEW.name, parent_name);
  NEW.age_min := COALESCE(NEW.age_min, parent_min);
  NEW.age_max := COALESCE(NEW.age_max, parent_max);
  RETURN NEW;
END $function$

;

CREATE OR REPLACE FUNCTION public.sessions_make_series_for_legacy_insert()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  tz text;
  new_series_id uuid;
BEGIN
  IF NEW.class_id IS NOT NULL THEN RETURN NEW; END IF;
  SELECT o.timezone INTO tz FROM orgs o WHERE o.id = NEW.org_id;
  INSERT INTO classes (
    org_id, session_id, name, age_min, age_max, capacity, location, weekdays,
    series_starts_at, series_ends_at
  )
  VALUES (
    NEW.org_id, NEW.session_id,
    COALESCE(NEW.name, (SELECT p.name FROM sessions p WHERE p.id = NEW.session_id), 'Untitled session'),
    NEW.age_min, NEW.age_max, NEW.capacity, NEW.location,
    ARRAY[extract(isodow FROM NEW.starts_at AT TIME ZONE tz)::smallint],
    NEW.starts_at, NEW.ends_at
  )
  RETURNING id INTO new_series_id;
  NEW.class_id := new_series_id;
  RETURN NEW;
END $function$

;

CREATE OR REPLACE FUNCTION public.sessions_widen_session_dates()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  tz text;
  first_day date;
  last_day date;
BEGIN
  IF NEW.dates_outside_session THEN
    RETURN NEW;
  END IF;
  SELECT o.timezone INTO tz FROM orgs o WHERE o.id = NEW.org_id;
  first_day := (NEW.starts_at AT TIME ZONE tz)::date;
  last_day := (NEW.ends_at AT TIME ZONE tz)::date;
  UPDATE sessions c
     SET starts_on = LEAST(COALESCE(c.starts_on, first_day), first_day),
         ends_on = GREATEST(COALESCE(c.ends_on, last_day), last_day)
   WHERE c.id = NEW.session_id AND c.org_id = NEW.org_id;
  RETURN NEW;
END $function$

;

