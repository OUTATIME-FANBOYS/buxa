-- One word for each thing. A class day is one date and time of a class (it was a "class meeting"); a project is what the
-- staff board belongs to (it was a "board"). Only names change: no row is added, removed or rewritten.
-- Sessions and classes already had the right names. Old code cannot run against these, so app and database deploy together.
-- drop-approved: v0.7.0 (renames: v0.7.0 is the first release that uses the new names, and v0.6 code cannot run against them)

ALTER TABLE boards RENAME TO projects;
ALTER TABLE board_columns RENAME TO project_columns;
ALTER TABLE board_activity RENAME TO project_activity;
ALTER TABLE class_meetings RENAME TO class_days;
ALTER TABLE session_instructors RENAME TO class_day_instructors;
ALTER TABLE meeting_participants RENAME TO class_day_participants;
ALTER TABLE meeting_attendance RENAME TO class_day_attendance;

ALTER TABLE project_activity RENAME COLUMN board_id TO project_id;
ALTER TABLE project_columns RENAME COLUMN board_id TO project_id;
ALTER TABLE enrolments RENAME COLUMN class_meeting_id TO class_day_id;
ALTER TABLE class_day_attendance RENAME COLUMN meeting_id TO class_day_id;
ALTER TABLE class_day_participants RENAME COLUMN meeting_id TO class_day_id;
ALTER TABLE project_invites RENAME COLUMN board_id TO project_id;
ALTER TABLE project_members RENAME COLUMN board_id TO project_id;
ALTER TABLE registration_classes RENAME COLUMN class_meeting_id TO class_day_id;
ALTER TABLE seat_holds RENAME COLUMN class_meeting_id TO class_day_id;
ALTER TABLE class_day_instructors RENAME COLUMN class_meeting_id TO class_day_id;
ALTER TABLE tasks RENAME COLUMN board_id TO project_id;

ALTER TABLE project_activity RENAME CONSTRAINT board_activity_actor_fkey TO project_activity_actor_fkey;
ALTER TABLE project_activity RENAME CONSTRAINT board_activity_board_fkey TO project_activity_project_fkey;
ALTER TABLE project_activity RENAME CONSTRAINT board_activity_detail_check TO project_activity_detail_check;
ALTER TABLE project_activity RENAME CONSTRAINT board_activity_pkey TO project_activity_pkey;
ALTER TABLE project_activity RENAME CONSTRAINT board_activity_seed_marker_check TO project_activity_seed_marker_check;
ALTER TABLE project_activity RENAME CONSTRAINT board_activity_task_fkey TO project_activity_task_fkey;
ALTER TABLE project_activity RENAME CONSTRAINT board_activity_verb_check TO project_activity_verb_check;
ALTER TABLE project_columns RENAME CONSTRAINT board_columns_board_fkey TO project_columns_project_fkey;
ALTER TABLE project_columns RENAME CONSTRAINT board_columns_kind_check TO project_columns_kind_check;
ALTER TABLE project_columns RENAME CONSTRAINT board_columns_name_check TO project_columns_name_check;
ALTER TABLE project_columns RENAME CONSTRAINT board_columns_org_board_id_key TO project_columns_org_project_id_key;
ALTER TABLE project_columns RENAME CONSTRAINT board_columns_pkey TO project_columns_pkey;
ALTER TABLE project_columns RENAME CONSTRAINT board_columns_seed_marker_check TO project_columns_seed_marker_check;
ALTER TABLE project_columns RENAME CONSTRAINT board_columns_version_check TO project_columns_version_check;
ALTER TABLE projects RENAME CONSTRAINT boards_created_by_fkey TO projects_created_by_fkey;
ALTER TABLE projects RENAME CONSTRAINT boards_description_check TO projects_description_check;
ALTER TABLE projects RENAME CONSTRAINT boards_name_check TO projects_name_check;
ALTER TABLE projects RENAME CONSTRAINT boards_org_id_fkey TO projects_org_id_fkey;
ALTER TABLE projects RENAME CONSTRAINT boards_org_id_id_key TO projects_org_id_id_key;
ALTER TABLE projects RENAME CONSTRAINT boards_pkey TO projects_pkey;
ALTER TABLE projects RENAME CONSTRAINT boards_seed_marker_check TO projects_seed_marker_check;
ALTER TABLE projects RENAME CONSTRAINT boards_version_check TO projects_version_check;
ALTER TABLE class_days RENAME CONSTRAINT class_meetings_age_max_check TO class_days_age_max_check;
ALTER TABLE class_days RENAME CONSTRAINT class_meetings_age_min_check TO class_days_age_min_check;
ALTER TABLE class_days RENAME CONSTRAINT class_meetings_ages_order TO class_days_ages_order;
ALTER TABLE class_days RENAME CONSTRAINT class_meetings_cancel_reason_check TO class_days_cancel_reason_check;
ALTER TABLE class_days RENAME CONSTRAINT class_meetings_capacity_check TO class_days_capacity_check;
ALTER TABLE class_days RENAME CONSTRAINT class_meetings_check TO class_days_check;
ALTER TABLE class_days RENAME CONSTRAINT class_meetings_class_fk TO class_days_class_fk;
ALTER TABLE class_days RENAME CONSTRAINT class_meetings_external_key_check TO class_days_external_key_check;
ALTER TABLE class_days RENAME CONSTRAINT class_meetings_location_check TO class_days_location_check;
ALTER TABLE class_days RENAME CONSTRAINT class_meetings_location_overlap TO class_days_location_overlap;
ALTER TABLE class_days RENAME CONSTRAINT class_meetings_name_check TO class_days_name_check;
ALTER TABLE class_days RENAME CONSTRAINT class_meetings_org_id_class_id_key TO class_days_org_id_class_id_key;
ALTER TABLE class_days RENAME CONSTRAINT class_meetings_org_id_fkey TO class_days_org_id_fkey;
ALTER TABLE class_days RENAME CONSTRAINT class_meetings_org_id_id_key TO class_days_org_id_id_key;
ALTER TABLE class_days RENAME CONSTRAINT class_meetings_org_id_session_id_fkey TO class_days_org_id_session_id_fkey;
ALTER TABLE class_days RENAME CONSTRAINT class_meetings_pkey TO class_days_pkey;
ALTER TABLE class_days RENAME CONSTRAINT class_meetings_ratio_both TO class_days_ratio_both;
ALTER TABLE class_days RENAME CONSTRAINT class_meetings_ratio_campers_check TO class_days_ratio_campers_check;
ALTER TABLE class_days RENAME CONSTRAINT class_meetings_ratio_instructors_check TO class_days_ratio_instructors_check;
ALTER TABLE class_days RENAME CONSTRAINT class_meetings_status_check TO class_days_status_check;
ALTER TABLE class_days RENAME CONSTRAINT class_meetings_status_shape TO class_days_status_shape;
ALTER TABLE class_day_attendance RENAME CONSTRAINT meeting_attendance_participant_fk TO class_day_attendance_participant_fk;
ALTER TABLE class_day_attendance RENAME CONSTRAINT meeting_attendance_pkey TO class_day_attendance_pkey;
ALTER TABLE class_day_attendance RENAME CONSTRAINT meeting_attendance_recorded_by_fkey TO class_day_attendance_recorded_by_fkey;
ALTER TABLE class_day_attendance RENAME CONSTRAINT meeting_attendance_status_check TO class_day_attendance_status_check;
ALTER TABLE class_day_participants RENAME CONSTRAINT meeting_participants_enrolment_fk TO class_day_participants_enrolment_fk;
ALTER TABLE class_day_participants RENAME CONSTRAINT meeting_participants_meeting_fk TO class_day_participants_class_day_fk;
ALTER TABLE class_day_participants RENAME CONSTRAINT meeting_participants_person_fk TO class_day_participants_person_fk;
ALTER TABLE class_day_participants RENAME CONSTRAINT meeting_participants_pkey TO class_day_participants_pkey;
ALTER TABLE project_invites RENAME CONSTRAINT project_invites_board_fkey TO project_invites_project_fkey;
ALTER TABLE project_members RENAME CONSTRAINT project_members_board_fkey TO project_members_project_fkey;
ALTER TABLE class_day_instructors RENAME CONSTRAINT session_instructors_org_id_fkey TO class_day_instructors_org_id_fkey;
ALTER TABLE class_day_instructors RENAME CONSTRAINT session_instructors_org_id_person_id_fkey TO class_day_instructors_org_id_person_id_fkey;
ALTER TABLE class_day_instructors RENAME CONSTRAINT session_instructors_org_id_session_id_fkey TO class_day_instructors_org_id_session_id_fkey;
ALTER TABLE class_day_instructors RENAME CONSTRAINT session_instructors_pkey TO class_day_instructors_pkey;
ALTER TABLE tasks RENAME CONSTRAINT tasks_board_fkey TO tasks_project_fkey;

ALTER INDEX board_activity_actor_id_fk_idx RENAME TO project_activity_actor_id_fk_idx;
ALTER INDEX board_activity_board_idx RENAME TO project_activity_project_idx;
ALTER INDEX board_activity_column_idx RENAME TO project_activity_column_idx;
ALTER INDEX board_activity_task_id_fk_idx RENAME TO project_activity_task_id_fk_idx;
ALTER INDEX board_columns_board_idx RENAME TO project_columns_project_idx;
ALTER INDEX board_columns_deleted_idx RENAME TO project_columns_deleted_idx;
ALTER INDEX boards_created_by_fk_idx RENAME TO projects_created_by_fk_idx;
ALTER INDEX class_meetings_org_class_idx RENAME TO class_days_org_class_idx;
ALTER INDEX class_meetings_org_external_key_idx RENAME TO class_days_org_external_key_idx;
ALTER INDEX class_meetings_org_id_class_id_fk_idx RENAME TO class_days_org_id_class_id_fk_idx;
ALTER INDEX class_meetings_org_session_idx RENAME TO class_days_org_session_idx;
ALTER INDEX class_meetings_org_time_idx RENAME TO class_days_org_time_idx;
ALTER INDEX meeting_attendance_recorded_by_idx RENAME TO class_day_attendance_recorded_by_idx;
ALTER INDEX meeting_participants_org_enrolment_idx RENAME TO class_day_participants_org_enrolment_idx;
ALTER INDEX meeting_participants_org_person_idx RENAME TO class_day_participants_org_person_idx;
ALTER INDEX project_invites_board_idx RENAME TO project_invites_project_idx;
ALTER INDEX session_instructors_org_person_idx RENAME TO class_day_instructors_org_person_idx;
ALTER INDEX tasks_board_column_idx RENAME TO tasks_project_column_idx;

ALTER TRIGGER board_columns_revision ON project_columns RENAME TO project_columns_revision;
ALTER TRIGGER board_columns_soft_delete_guard ON project_columns RENAME TO project_columns_soft_delete_guard;
ALTER TRIGGER boards_revision ON projects RENAME TO projects_revision;
ALTER TRIGGER class_meetings_capacity_floor ON class_days RENAME TO class_days_capacity_floor;
ALTER TRIGGER class_meetings_fill_from_session ON class_days RENAME TO class_days_fill_from_session;
ALTER TRIGGER class_meetings_instructor_overlap ON class_days RENAME TO class_days_instructor_overlap;
ALTER TRIGGER class_meetings_make_class_for_legacy_insert ON class_days RENAME TO class_days_make_class_for_legacy_insert;
ALTER TRIGGER class_meetings_participants ON class_days RENAME TO class_days_participants;
ALTER TRIGGER class_meetings_widen_session_dates ON class_days RENAME TO class_days_widen_session_dates;
ALTER TRIGGER meeting_participants_overlap ON class_day_participants RENAME TO class_day_participants_overlap;
ALTER TRIGGER session_instructors_overlap ON class_day_instructors RENAME TO class_day_instructors_overlap;

ALTER POLICY board_activity_staff_insert ON project_activity RENAME TO project_activity_staff_insert;
ALTER POLICY board_activity_visible_read ON project_activity RENAME TO project_activity_visible_read;
ALTER POLICY board_columns_admin_delete ON project_columns RENAME TO project_columns_admin_delete;
ALTER POLICY board_columns_admin_insert ON project_columns RENAME TO project_columns_admin_insert;
ALTER POLICY board_columns_admin_update ON project_columns RENAME TO project_columns_admin_update;
ALTER POLICY board_columns_visible_read ON project_columns RENAME TO project_columns_visible_read;
ALTER POLICY boards_admin_delete ON projects RENAME TO projects_admin_delete;
ALTER POLICY boards_admin_insert ON projects RENAME TO projects_admin_insert;
ALTER POLICY boards_admin_update ON projects RENAME TO projects_admin_update;
ALTER POLICY boards_visible_read ON projects RENAME TO projects_visible_read;
ALTER POLICY class_meetings_guardian_read ON class_days RENAME TO class_days_guardian_read;
ALTER POLICY class_meetings_tenant ON class_days RENAME TO class_days_tenant;
ALTER POLICY class_meetings_volunteer_delete ON class_days RENAME TO class_days_volunteer_delete;
ALTER POLICY class_meetings_volunteer_insert ON class_days RENAME TO class_days_volunteer_insert;
ALTER POLICY class_meetings_volunteer_update ON class_days RENAME TO class_days_volunteer_update;
ALTER POLICY meeting_attendance_instructor_window ON class_day_attendance RENAME TO class_day_attendance_instructor_window;
ALTER POLICY meeting_attendance_instructor_window_delete ON class_day_attendance RENAME TO class_day_attendance_instructor_window_delete;
ALTER POLICY meeting_attendance_instructor_window_insert ON class_day_attendance RENAME TO class_day_attendance_instructor_window_insert;
ALTER POLICY meeting_attendance_instructor_window_update ON class_day_attendance RENAME TO class_day_attendance_instructor_window_update;
ALTER POLICY meeting_attendance_mark_delete ON class_day_attendance RENAME TO class_day_attendance_mark_delete;
ALTER POLICY meeting_attendance_mark_insert ON class_day_attendance RENAME TO class_day_attendance_mark_insert;
ALTER POLICY meeting_attendance_mark_update ON class_day_attendance RENAME TO class_day_attendance_mark_update;
ALTER POLICY meeting_attendance_tenant ON class_day_attendance RENAME TO class_day_attendance_tenant;
ALTER POLICY meeting_participants_guardian_read ON class_day_participants RENAME TO class_day_participants_guardian_read;
ALTER POLICY meeting_participants_instructor_window ON class_day_participants RENAME TO class_day_participants_instructor_window;
ALTER POLICY meeting_participants_instructor_window_delete ON class_day_participants RENAME TO class_day_participants_instructor_window_delete;
ALTER POLICY meeting_participants_instructor_window_insert ON class_day_participants RENAME TO class_day_participants_instructor_window_insert;
ALTER POLICY meeting_participants_instructor_window_update ON class_day_participants RENAME TO class_day_participants_instructor_window_update;
ALTER POLICY meeting_participants_tenant ON class_day_participants RENAME TO class_day_participants_tenant;
ALTER POLICY session_instructors_tenant ON class_day_instructors RENAME TO class_day_instructors_tenant;

ALTER FUNCTION buxa_orgs_with_purgeable_board_rows(p_retention interval) RENAME TO buxa_orgs_with_purgeable_project_rows;
ALTER FUNCTION buxa_scrub_purged_board_activity(p_task_ids uuid[], p_column_ids uuid[], p_retention interval) RENAME TO buxa_scrub_purged_project_activity;
ALTER FUNCTION class_meetings_refuse_instructor_overlap() RENAME TO class_days_refuse_instructor_overlap;
ALTER FUNCTION class_meetings_sync_participants() RENAME TO class_days_sync_participants;
ALTER FUNCTION is_board_creator(p_board uuid) RENAME TO is_project_creator;
ALTER FUNCTION kanban_board_row_revision() RENAME TO kanban_project_row_revision;
ALTER FUNCTION kanban_bump_board(p_org uuid, p_board uuid) RENAME TO kanban_bump_project;
ALTER FUNCTION kanban_revision_by_board() RENAME TO kanban_revision_by_project;
ALTER FUNCTION meeting_participants_refuse_overlap() RENAME TO class_day_participants_refuse_overlap;
ALTER FUNCTION session_instructors_refuse_overlap() RENAME TO class_day_instructors_refuse_overlap;

-- Function bodies are stored as text, so each one that uses an old name is written again.
CREATE OR REPLACE FUNCTION public.buxa_accept_project_invite(p_hash bytea)
 RETURNS TABLE(accepted_org_id uuid, accepted_board_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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

  INSERT INTO public.project_members (org_id, project_id, person_id, role, added_by)
    VALUES (v_invite.org_id, v_invite.project_id, v_user, 'member', v_invite.created_by)
    ON CONFLICT (org_id, project_id, person_id) DO NOTHING;

  UPDATE public.project_invites SET accepted_at = now(), accepted_by = v_user WHERE id = v_invite.id;
  INSERT INTO public.audit_log (org_id, actor_id, action, entity, entity_id, data)
    VALUES (v_invite.org_id, v_user, 'project.invite_accept', 'board', v_invite.project_id::text, '{}'::jsonb);

  RETURN QUERY SELECT v_invite.org_id, v_invite.project_id;
END;
$function$;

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
    JOIN class_days s ON s.org_id = e.org_id AND s.id = e.class_day_id
                   AND s.status = 'active' AND NOT s.dates_outside_session
    JOIN sessions c ON c.org_id = s.org_id AND c.id = s.session_id AND c.status = 'live' AND c.archived_at IS NULL
    JOIN orgs o ON o.id = hm.org_id
   WHERE hm.org_id = p_org AND hm.household_id = p_household
     AND (s.starts_at AT TIME ZONE o.timezone)::date = (now() AT TIME ZONE o.timezone)::date;
$function$;

CREATE OR REPLACE FUNCTION public.buxa_calendar_feed_classes(p_hash bytea)
 RETURNS TABLE(id uuid, class_name text, starts_at timestamp with time zone, ends_at timestamp with time zone, location text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT s.id, s.name, s.starts_at, s.ends_at, s.location
    FROM calendar_tokens t
    JOIN orgs o ON o.id = t.org_id AND o.archived_at IS NULL
    JOIN class_days s ON s.org_id = t.org_id
   WHERE t.token_hash = p_hash
     AND t.user_id IS NULL
     AND s.status = 'active'
   ORDER BY s.starts_at, s.id;
$function$;

CREATE OR REPLACE FUNCTION public.buxa_can_mark_attendance(p_org_id uuid, p_meeting_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.class_days cm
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
                        JOIN public.class_day_instructors si ON si.org_id = p.org_id AND si.person_id = p.id
                       WHERE p.org_id = p_org_id AND p.user_id = public.current_user_id() AND si.class_day_id = cm.id
                         AND public.buxa_assignment_open(p_org_id, cm.class_id, p.id))
             ELSE false
           END
  )
$function$;

CREATE OR REPLACE FUNCTION public.buxa_closed_class_ids()
 RETURNS uuid[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT COALESCE(array_agg(DISTINCT cm.class_id), '{}')
    FROM public.org_members m
    JOIN public.people p ON p.org_id = m.org_id AND p.user_id = m.user_id
    JOIN public.person_roles r ON r.org_id = p.org_id AND r.person_id = p.id AND r.role = 'instructor'
    JOIN public.class_day_instructors si ON si.org_id = p.org_id AND si.person_id = p.id
    JOIN public.class_days cm ON cm.org_id = si.org_id AND cm.id = si.class_day_id
   WHERE m.org_id = public.current_org() AND m.user_id = public.current_user_id() AND m.role = 'viewer'
     AND NOT public.buxa_assignment_open(m.org_id, cm.class_id, p.id)
$function$;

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
  SELECT class_id INTO v_series_id FROM class_days WHERE id = p_class_id AND org_id = p_org_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Class not found' USING ERRCODE = 'P0002';
  END IF;
  IF EXISTS (SELECT 1 FROM enrolments WHERE org_id = p_org_id AND class_id = v_series_id)
     OR EXISTS (SELECT 1 FROM seat_holds WHERE org_id = p_org_id AND class_id = v_series_id)
     OR EXISTS (SELECT 1 FROM registration_classes WHERE org_id = p_org_id AND class_id = v_series_id) THEN
    RAISE EXCEPTION 'The class has enrolments' USING ERRCODE = '23503', CONSTRAINT = 'sessions_has_enrolments';
  END IF;
  DELETE FROM class_days WHERE id = p_class_id AND org_id = p_org_id;
END $function$;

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
       SELECT 1 FROM class_days s
        WHERE s.org_id = p_org_id AND s.session_id = p_session_id
          AND (EXISTS (SELECT 1 FROM enrolments e WHERE e.class_day_id = s.id)
            OR EXISTS (SELECT 1 FROM seat_holds h WHERE h.class_day_id = s.id)
            OR EXISTS (SELECT 1 FROM registration_classes rc WHERE rc.class_day_id = s.id))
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
    DELETE FROM class_days AS s
     WHERE s.org_id = p_org_id AND s.session_id = p_session_id
     RETURNING s.id, s.name;
  DELETE FROM sessions AS c WHERE c.id = p_session_id AND c.org_id = p_org_id;
END $function$;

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
  DELETE FROM class_days WHERE id = ANY (p_occurrence_ids) AND class_id = p_series_id AND org_id = p_org_id;
END $function$;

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
  DELETE FROM class_days WHERE class_id = p_series_id AND org_id = p_org_id;
  DELETE FROM classes WHERE id = p_series_id AND org_id = p_org_id;
END $function$;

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
       SELECT 1 FROM class_days s
        WHERE s.org_id = p_org_id AND s.session_id = p_session_id
          AND (EXISTS (SELECT 1 FROM enrolments e WHERE e.class_day_id = s.id)
            OR EXISTS (SELECT 1 FROM seat_holds h WHERE h.class_day_id = s.id)
            OR EXISTS (SELECT 1 FROM registration_classes rc WHERE rc.class_day_id = s.id))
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
    DELETE FROM class_days AS s
     WHERE s.org_id = p_org_id AND s.session_id = p_session_id
     RETURNING s.id, s.name;
  DELETE FROM sessions AS c WHERE c.id = p_session_id AND c.org_id = p_org_id;
END $function$;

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

  SELECT max(s.ends_at) INTO v_season FROM class_days s WHERE s.org_id = v_org;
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
END $function$;

CREATE OR REPLACE FUNCTION public.buxa_kiosk_link_live(p_link uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM kiosk_links k
      JOIN orgs o ON o.id = k.org_id AND o.archived_at IS NULL
      JOIN sessions s ON s.org_id = k.org_id AND s.id = k.session_id AND s.status = 'live' AND s.archived_at IS NULL
     WHERE k.id = p_link AND k.revoked_at IS NULL
       AND (now() AT TIME ZONE o.timezone)::date <= COALESCE(
             s.ends_on,
             (SELECT max((m.ends_at AT TIME ZONE o.timezone)::date) FROM class_days m
               WHERE m.org_id = s.org_id AND m.session_id = s.id AND m.status = 'active'),
             (now() AT TIME ZONE o.timezone)::date))
$function$;

CREATE OR REPLACE FUNCTION public.buxa_orgs_with_purgeable_project_rows(p_retention interval)
 RETURNS TABLE(org_id uuid, user_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT e.org_id,
         (SELECT m.user_id FROM org_members m
           WHERE m.org_id = e.org_id AND m.role IN ('owner', 'admin')
             AND (m.expires_at IS NULL OR m.expires_at > now())
           ORDER BY (m.role = 'owner') DESC, m.created_at, m.user_id
           LIMIT 1)
    FROM (SELECT DISTINCT t.org_id FROM tasks t WHERE t.deleted_at IS NOT NULL AND t.deleted_at < now() - p_retention
          UNION
          SELECT DISTINCT c.org_id FROM project_columns c WHERE c.deleted_at IS NOT NULL AND c.deleted_at < now() - p_retention) e
   ORDER BY e.org_id
$function$;

CREATE OR REPLACE FUNCTION public.buxa_public_classes(p_slug text, p_session_id uuid, p_from timestamp with time zone)
 RETURNS TABLE(class_name text, age_min integer, age_max integer, location text, starts_at timestamp with time zone, ends_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT s.name, s.age_min, s.age_max, s.location, s.starts_at, s.ends_at
    FROM class_days s
    JOIN sessions p ON p.id = s.session_id AND p.org_id = s.org_id
    JOIN orgs o ON o.id = p.org_id
   WHERE o.slug = p_slug AND o.archived_at IS NULL AND p.id = p_session_id AND p.is_public
     AND p.status = 'live' AND p.archived_at IS NULL
     AND s.ends_at >= p_from
   ORDER BY s.starts_at, s.id;
$function$;

CREATE OR REPLACE FUNCTION public.buxa_public_classes_v2(p_slug text, p_session_id uuid, p_from timestamp with time zone)
 RETURNS TABLE(class_name text, age_min integer, age_max integer, location text, starts_at timestamp with time zone, ends_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT s.name, s.age_min, s.age_max, s.location, s.starts_at, s.ends_at
    FROM class_days s
    JOIN sessions p ON p.id = s.session_id AND p.org_id = s.org_id
    JOIN orgs o ON o.id = p.org_id
   WHERE o.slug = p_slug AND o.archived_at IS NULL AND p.id = p_session_id AND p.is_public
     AND p.status = 'live' AND p.archived_at IS NULL
     AND NOT s.dates_outside_session
     AND s.status = 'active'
     AND s.ends_at >= p_from
   ORDER BY s.starts_at, s.id;
$function$;

CREATE OR REPLACE FUNCTION public.buxa_refuse_instructor_overlap(p_org_id uuid, p_meeting_id uuid, p_person_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  mine public.class_days;
  clash record;
BEGIN
  -- Writes for one instructor run one after the other, so two cannot both pass the check.
  PERFORM pg_advisory_xact_lock(hashtextextended('instructor:' || p_org_id::text || ':' || p_person_id::text, 0));
  SELECT * INTO mine FROM public.class_days WHERE org_id = p_org_id AND id = p_meeting_id FOR SHARE;
  IF mine.status IS DISTINCT FROM 'active' THEN
    RETURN;
  END IF;

  SELECT theirs.name, theirs.starts_at AT TIME ZONE o.timezone AS starts_local, theirs.ends_at AT TIME ZONE o.timezone AS ends_local,
         mine.starts_at AT TIME ZONE o.timezone AS mine_local, p.given_name || ' ' || p.family_name AS instructor
    INTO clash
    FROM public.class_day_instructors si
    JOIN public.class_days theirs ON theirs.org_id = si.org_id AND theirs.id = si.class_day_id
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
END $function$;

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
  IF NOT EXISTS (SELECT 1 FROM class_days WHERE id = p_class_id AND org_id = p_org_id) THEN
    RAISE EXCEPTION 'Class not found' USING ERRCODE = 'P0002';
  END IF;
  IF (SELECT count(*) FROM people WHERE org_id = p_org_id AND id = ANY (p_person_ids)) <> cardinality(p_person_ids) THEN
    RAISE EXCEPTION 'Instructor not found' USING ERRCODE = 'P0002';
  END IF;
  DELETE FROM class_day_instructors
   WHERE class_day_id = p_class_id AND org_id = p_org_id AND person_id <> ALL (p_person_ids);
  INSERT INTO class_day_instructors (org_id, class_day_id, person_id)
    SELECT p_org_id, p_class_id, unnest(p_person_ids)
    ON CONFLICT DO NOTHING;
END $function$;

CREATE OR REPLACE FUNCTION public.buxa_scrub_purged_project_activity(p_task_ids uuid[], p_column_ids uuid[], p_retention interval)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_count integer;
BEGIN
  IF public.current_org() IS NULL
     OR COALESCE(public.is_member(public.current_org())::text, '') NOT IN ('admin', 'owner') THEN
    RAISE EXCEPTION 'Only an admin or owner can purge deleted board items.' USING ERRCODE = '42501';
  END IF;

  WITH scrubbed AS (
    UPDATE public.project_activity a
       SET task_title = NULL, detail = ''
     WHERE a.org_id = public.current_org()
       AND (
         a.task_id IN (SELECT t.id FROM public.tasks t
                        WHERE t.org_id = public.current_org() AND t.id = ANY(COALESCE(p_task_ids, '{}'))
                          AND t.deleted_at IS NOT NULL AND t.deleted_at < now() - p_retention)
         OR a.column_id IN (SELECT c.id FROM public.project_columns c
                             WHERE c.org_id = public.current_org() AND c.id = ANY(COALESCE(p_column_ids, '{}'))
                               AND c.deleted_at IS NOT NULL AND c.deleted_at < now() - p_retention)
       )
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_count FROM scrubbed;

  RETURN v_count;
END;
$function$;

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
    JOIN class_day_instructors si ON si.org_id = p.org_id AND si.person_id = p.id
    JOIN class_days s ON s.org_id = si.org_id AND s.id = si.class_day_id
   WHERE t.token_hash = p_hash
     AND t.user_id IS NOT NULL
     AND s.status = 'active'
   ORDER BY s.starts_at, s.id;
$function$;

CREATE OR REPLACE FUNCTION public.buxa_window_hides(p_person_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT EXISTS (
      SELECT 1 FROM public.enrolments e
       WHERE e.org_id = public.current_org() AND e.person_id = p_person_id AND e.status <> 'cancelled'
         AND e.class_id = ANY (public.buxa_closed_class_ids())
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.enrolments e
        JOIN public.class_days cm ON cm.org_id = e.org_id AND cm.class_id = e.class_id
        JOIN public.class_day_instructors si ON si.org_id = cm.org_id AND si.class_day_id = cm.id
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
$function$;

CREATE OR REPLACE FUNCTION public.camp_message_viewer(p_org uuid)
 RETURNS TABLE(is_guardian boolean, is_instructor boolean, class_ids text[])
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_user uuid := public.current_user_id();
BEGIN
  IF v_user IS NULL OR p_org IS DISTINCT FROM public.current_org() THEN
    RETURN QUERY SELECT false, false, ARRAY[]::text[];
    RETURN;
  END IF;

  RETURN QUERY SELECT
    EXISTS (SELECT 1 FROM public.guardian_logins gl WHERE gl.org_id = p_org AND gl.user_id = v_user),
    EXISTS (
      SELECT 1 FROM public.person_roles pr
        JOIN public.people p ON p.org_id = pr.org_id AND p.id = pr.person_id
       WHERE pr.org_id = p_org AND pr.role = 'instructor' AND p.user_id = v_user
    ),
    COALESCE((
      SELECT array_agg(DISTINCT cm.class_id::text)
        FROM public.class_day_instructors si
        JOIN public.people p ON p.org_id = si.org_id AND p.id = si.person_id
        JOIN public.class_days cm ON cm.org_id = si.org_id AND cm.id = si.class_day_id
       WHERE si.org_id = p_org AND p.user_id = v_user
    ), ARRAY[]::text[]);
END;
$function$;

CREATE OR REPLACE FUNCTION public.can_edit_project(p_board uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT public.can_see_project(p_board) AND (
    (public.is_member(public.current_org()) = ANY (ARRAY['admin'::public.org_role, 'owner'::public.org_role]))
    OR EXISTS (
      SELECT 1 FROM public.project_members pm
       WHERE pm.org_id = public.current_org()
         AND pm.project_id = p_board
         AND pm.person_id = public.current_user_id()
         AND pm.access = 'edit'
    )
  )
$function$;

CREATE OR REPLACE FUNCTION public.can_manage_project_invites(p_board uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.projects b
     WHERE b.id = p_board
       AND b.org_id = public.current_org()
       AND public.is_member(b.org_id) IN ('admin'::public.org_role, 'owner'::public.org_role)
  );
$function$;

CREATE OR REPLACE FUNCTION public.can_see_project(p_board uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
      FROM public.projects b
     WHERE b.id = p_board
       AND b.org_id = public.current_org()
       AND (
         public.is_member(b.org_id) = ANY (ARRAY['admin'::public.org_role, 'owner'::public.org_role])
         OR EXISTS (
           SELECT 1 FROM public.project_members pm
            WHERE pm.org_id = b.org_id AND pm.project_id = b.id AND pm.person_id = public.current_user_id()
         )
       )
  );
$function$;

CREATE OR REPLACE FUNCTION public.class_days_refuse_instructor_overlap()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  PERFORM public.buxa_refuse_instructor_overlap(NEW.org_id, NEW.id, si.person_id)
     FROM public.class_day_instructors si
    WHERE si.org_id = NEW.org_id AND si.class_day_id = NEW.id
    ORDER BY si.person_id;
  RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION public.class_days_sync_participants()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.class_id = OLD.class_id AND NEW.starts_at = OLD.starts_at THEN
      RETURN NULL;
    END IF;
    DELETE FROM public.class_day_participants mp
     USING public.enrolments e, public.orgs o
     WHERE mp.org_id = NEW.org_id AND mp.class_day_id = NEW.id
       AND e.org_id = mp.org_id AND e.id = mp.enrolment_id AND o.id = mp.org_id
       AND (NEW.class_id <> OLD.class_id
            OR (NEW.starts_at AT TIME ZONE o.timezone)::date < (e.enrolled_at AT TIME ZONE o.timezone)::date)
       AND NOT EXISTS (SELECT 1 FROM public.class_day_attendance a
                        WHERE a.org_id = mp.org_id AND a.class_day_id = mp.class_day_id AND a.person_id = mp.person_id);
  END IF;
  PERFORM 1 FROM public.classes WHERE id = NEW.class_id FOR NO KEY UPDATE;
  INSERT INTO public.class_day_participants (org_id, class_day_id, person_id, enrolment_id)
  SELECT NEW.org_id, NEW.id, e.person_id, e.id FROM public.enrolments e
    JOIN public.orgs o ON o.id = e.org_id
   WHERE e.org_id = NEW.org_id AND e.class_id = NEW.class_id AND e.status = 'enrolled'
     AND (NEW.starts_at AT TIME ZONE o.timezone)::date >= (e.enrolled_at AT TIME ZONE o.timezone)::date
  ON CONFLICT (org_id, class_day_id, person_id) DO NOTHING;
  RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION public.classes_refuse_delete_with_classes()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;
  IF EXISTS (SELECT 1 FROM class_days WHERE session_id = OLD.id) THEN
    RAISE EXCEPTION 'The session has classes' USING ERRCODE = '23503', CONSTRAINT = 'classes_has_classes';
  END IF;
  RETURN OLD;
END $function$;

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
      JOIN class_days mine ON mine.org_id = NEW.org_id AND mine.class_id = NEW.class_id AND mine.status = 'active'
      JOIN class_days theirs ON theirs.org_id = other.org_id AND theirs.class_id = other.class_id AND theirs.status = 'active'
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
END $function$;

CREATE OR REPLACE FUNCTION public.enrolments_sync_participants()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.status = 'enrolled' AND OLD.status = 'enrolled' AND NEW.class_id = OLD.class_id AND NEW.person_id = OLD.person_id THEN
      RETURN NULL;
    END IF;
    DELETE FROM public.class_day_participants mp
     WHERE mp.org_id = OLD.org_id AND mp.enrolment_id = OLD.id
       AND NOT EXISTS (SELECT 1 FROM public.class_day_attendance a
                        WHERE a.org_id = mp.org_id AND a.class_day_id = mp.class_day_id AND a.person_id = mp.person_id);
  END IF;
  IF NEW.status = 'enrolled' THEN
    -- Waits for a class day being added at the same moment, so neither misses the other.
    PERFORM 1 FROM public.classes WHERE id = NEW.class_id FOR NO KEY UPDATE;
    INSERT INTO public.class_day_participants (org_id, class_day_id, person_id, enrolment_id)
    SELECT cm.org_id, cm.id, NEW.person_id, NEW.id FROM public.class_days cm
      JOIN public.orgs o ON o.id = cm.org_id
     WHERE cm.org_id = NEW.org_id AND cm.class_id = NEW.class_id
       AND (cm.starts_at AT TIME ZONE o.timezone)::date >= (NEW.enrolled_at AT TIME ZONE o.timezone)::date
    ON CONFLICT (org_id, class_day_id, person_id) DO UPDATE SET enrolment_id = EXCLUDED.enrolment_id;
  END IF;
  RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION public.fill_class_series_from_session()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF NEW.class_id IS NULL THEN
    SELECT s.class_id INTO NEW.class_id FROM class_days s WHERE s.org_id = NEW.org_id AND s.id = NEW.class_day_id;
    -- No such occurrence in this camp: a value that matches no series, so the composite key refuses the row (23503).
    IF NEW.class_id IS NULL THEN NEW.class_id := gen_random_uuid(); END IF;
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.fill_series_from_session()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF NEW.class_id IS NULL THEN
    SELECT s.class_id INTO NEW.class_id FROM class_days s WHERE s.org_id = NEW.org_id AND s.id = NEW.class_day_id;
    -- No such occurrence in this camp: a value that matches no series, so the composite key refuses the row (23503).
    IF NEW.class_id IS NULL THEN NEW.class_id := gen_random_uuid(); END IF;
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.is_project_creator(p_board uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.projects b
     WHERE b.id = p_board AND b.org_id = public.current_org() AND b.created_by = public.current_user_id()
  );
$function$;

CREATE OR REPLACE FUNCTION public.kanban_bump_project(p_org uuid, p_board uuid)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  UPDATE public.projects SET revision = revision + 1, changed_at = now()
  WHERE org_id = p_org AND id = p_board AND public.is_member(p_org) IS NOT NULL;
$function$;

CREATE OR REPLACE FUNCTION public.kanban_revision_by_project()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  -- A save that changes nothing is not a change.
  IF TG_OP = 'UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    PERFORM public.kanban_bump_project(OLD.org_id, OLD.project_id);
    RETURN OLD;
  END IF;
  PERFORM public.kanban_bump_project(NEW.org_id, NEW.project_id);
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.kanban_revision_by_task()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_task uuid;
  v_board uuid;
  v_org uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    v_task := OLD.task_id;
    v_org := OLD.org_id;
  ELSE
    v_task := NEW.task_id;
    v_org := NEW.org_id;
  END IF;
  SELECT project_id INTO v_board FROM public.tasks WHERE id = v_task AND org_id = v_org AND public.is_member(v_org) IS NOT NULL;
  IF v_board IS NOT NULL THEN
    PERFORM public.kanban_bump_project(v_org, v_board);
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.class_day_participants_refuse_overlap()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
      FROM public.class_day_participants other
      JOIN public.class_days theirs ON theirs.org_id = other.org_id AND theirs.id = other.class_day_id AND theirs.status = 'active'
      JOIN public.class_days mine ON mine.org_id = NEW.org_id AND mine.id = NEW.class_day_id
     WHERE other.org_id = NEW.org_id
       AND other.person_id = NEW.person_id
       AND other.class_day_id <> NEW.class_day_id
       AND tstzrange(mine.starts_at, mine.ends_at) && tstzrange(theirs.starts_at, theirs.ends_at)
  ) THEN
    RAISE EXCEPTION 'this child is already scheduled in a meeting that overlaps this one'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'class_day_participants_overlap';
  END IF;

  RETURN NEW;
END $function$;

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
     OR NEW.class_day_id IS DISTINCT FROM OLD.class_day_id
     OR NEW.class_id IS DISTINCT FROM OLD.class_id
     OR NEW.household_id IS DISTINCT FROM OLD.household_id
     OR NEW.person_id IS DISTINCT FROM OLD.person_id
     OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'a hold keeps its class, household, child and expiry' USING ERRCODE = 'check_violation', CONSTRAINT = 'seat_holds_place_fixed';
  END IF;

  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.class_day_instructors_refuse_overlap()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  PERFORM public.buxa_refuse_instructor_overlap(NEW.org_id, NEW.class_day_id, NEW.person_id);
  RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION public.session_seats_taken(p_session_id uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE
AS $function$
  SELECT series_seats_taken(s.class_id) FROM class_days s WHERE s.id = p_session_id
$function$;
