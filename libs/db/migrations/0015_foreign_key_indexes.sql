-- Index every foreign key on its own columns, camp column first.
--
-- A foreign key with no index makes every delete or update of the parent scan the child table, and takes locks while it does.
-- The audit of the dev database found 54 foreign keys with no index starting on their columns. Each index below is named for its table
-- and columns, and the camp column leads when the key carries one, so row-level security's camp filter can use it.
--
-- Plain CREATE INDEX (not CONCURRENTLY): the migration runner applies each file in a transaction, and CONCURRENTLY cannot run in one.
-- The tables are small today. Before this runs on a large production table, build it by hand with CONCURRENTLY first; a later
-- IF NOT EXISTS here then does nothing.

CREATE INDEX IF NOT EXISTS assignments_org_id_group_id_session_id_fk_idx ON public.assignments (org_id, group_id, session_id);
CREATE INDEX IF NOT EXISTS assignments_org_id_person_id_fk_idx ON public.assignments (org_id, person_id);
CREATE INDEX IF NOT EXISTS assignments_org_id_room_id_session_id_fk_idx ON public.assignments (org_id, room_id, session_id);
CREATE INDEX IF NOT EXISTS assignments_org_id_session_id_fk_idx ON public.assignments (org_id, session_id);
CREATE INDEX IF NOT EXISTS audit_log_actor_id_fk_idx ON public.audit_log (actor_id);
CREATE INDEX IF NOT EXISTS board_activity_task_id_fk_idx ON public.board_activity (task_id);
CREATE INDEX IF NOT EXISTS board_activity_actor_id_fk_idx ON public.board_activity (actor_id);
CREATE INDEX IF NOT EXISTS boards_created_by_fk_idx ON public.boards (created_by);
CREATE INDEX IF NOT EXISTS camp_gates_rotated_by_fk_idx ON public.camp_gates (rotated_by);
CREATE INDEX IF NOT EXISTS check_ins_org_id_person_id_fk_idx ON public.check_ins (org_id, person_id);
CREATE INDEX IF NOT EXISTS check_ins_checked_out_by_fk_idx ON public.check_ins (checked_out_by);
CREATE INDEX IF NOT EXISTS check_ins_org_id_collected_by_person_id_fk_idx ON public.check_ins (org_id, collected_by_person_id);
CREATE INDEX IF NOT EXISTS check_ins_checked_in_by_fk_idx ON public.check_ins (checked_in_by);
CREATE INDEX IF NOT EXISTS class_series_org_id_class_id_fk_idx ON public.class_series (org_id, class_id);
CREATE INDEX IF NOT EXISTS credentials_issued_by_fk_idx ON public.credentials (issued_by);
CREATE INDEX IF NOT EXISTS credentials_org_id_person_id_fk_idx ON public.credentials (org_id, person_id);
CREATE INDEX IF NOT EXISTS device_tokens_revoked_by_fk_idx ON public.device_tokens (revoked_by);
CREATE INDEX IF NOT EXISTS enrolments_org_id_session_id_series_id_fk_idx ON public.enrolments (org_id, session_id, series_id);
CREATE INDEX IF NOT EXISTS gate_verification_codes_requested_by_fk_idx ON public.gate_verification_codes (requested_by);
CREATE INDEX IF NOT EXISTS household_members_org_id_household_id_fk_idx ON public.household_members (org_id, household_id);
CREATE INDEX IF NOT EXISTS member_invites_accepted_by_fk_idx ON public.member_invites (accepted_by);
CREATE INDEX IF NOT EXISTS member_invites_created_by_fk_idx ON public.member_invites (created_by);
CREATE INDEX IF NOT EXISTS member_options_set_by_fk_idx ON public.member_options (set_by);
CREATE INDEX IF NOT EXISTS people_user_id_fk_idx ON public.people (user_id);
CREATE INDEX IF NOT EXISTS person_roles_org_id_person_id_fk_idx ON public.person_roles (org_id, person_id);
CREATE INDEX IF NOT EXISTS project_members_added_by_fk_idx ON public.project_members (added_by);
CREATE INDEX IF NOT EXISTS project_members_org_id_board_id_fk_idx ON public.project_members (org_id, board_id);
CREATE INDEX IF NOT EXISTS registration_classes_org_id_person_id_fk_idx ON public.registration_classes (org_id, person_id);
CREATE INDEX IF NOT EXISTS registration_classes_paid_by_fk_idx ON public.registration_classes (paid_by);
CREATE INDEX IF NOT EXISTS registration_classes_org_id_class_id_series_id_fk_idx ON public.registration_classes (org_id, class_id, series_id);
CREATE INDEX IF NOT EXISTS registration_classes_org_id_enrolment_id_fk_idx ON public.registration_classes (org_id, enrolment_id);
CREATE INDEX IF NOT EXISTS registration_classes_org_id_hold_id_fk_idx ON public.registration_classes (org_id, hold_id);
CREATE INDEX IF NOT EXISTS registration_files_reviewed_by_fk_idx ON public.registration_files (reviewed_by);
CREATE INDEX IF NOT EXISTS registration_files_uploaded_by_fk_idx ON public.registration_files (uploaded_by);
CREATE INDEX IF NOT EXISTS registration_form_files_uploaded_by_fk_idx ON public.registration_form_files (uploaded_by);
CREATE INDEX IF NOT EXISTS registration_forms_org_id_id_published_version_fk_idx ON public.registration_forms (org_id, id, published_version);
CREATE INDEX IF NOT EXISTS registration_form_sessions_org_id_form_id_fk_idx ON public.registration_form_sessions (org_id, form_id);
CREATE INDEX IF NOT EXISTS registration_form_versions_published_by_fk_idx ON public.registration_form_versions (published_by);
CREATE INDEX IF NOT EXISTS registrations_withdrawn_by_fk_idx ON public.registrations (withdrawn_by);
CREATE INDEX IF NOT EXISTS registrations_archived_by_fk_idx ON public.registrations (archived_by);
CREATE INDEX IF NOT EXISTS registrations_confirmed_by_fk_idx ON public.registrations (confirmed_by);
CREATE INDEX IF NOT EXISTS registrations_org_id_form_id_form_version_fk_idx ON public.registrations (org_id, form_id, form_version);
CREATE INDEX IF NOT EXISTS registrations_submitted_by_fk_idx ON public.registrations (submitted_by);
CREATE INDEX IF NOT EXISTS registration_sessions_org_id_registration_id_fk_idx ON public.registration_sessions (org_id, registration_id);
CREATE INDEX IF NOT EXISTS seat_holds_org_id_household_id_fk_idx ON public.seat_holds (org_id, household_id);
CREATE INDEX IF NOT EXISTS seat_holds_org_id_session_id_series_id_fk_idx ON public.seat_holds (org_id, session_id, series_id);
CREATE INDEX IF NOT EXISTS session_instructors_org_id_session_id_fk_idx ON public.session_instructors (org_id, session_id);
CREATE INDEX IF NOT EXISTS session_purchases_org_id_session_id_fk_idx ON public.session_purchases (org_id, session_id);
CREATE INDEX IF NOT EXISTS session_purchases_person_id_fk_idx ON public.session_purchases (person_id);
CREATE INDEX IF NOT EXISTS session_purchases_registration_id_fk_idx ON public.session_purchases (registration_id);
CREATE INDEX IF NOT EXISTS sessions_org_id_series_id_class_id_fk_idx ON public.sessions (org_id, series_id, class_id);
CREATE INDEX IF NOT EXISTS task_comments_org_id_author_id_fk_idx ON public.task_comments (org_id, author_id);
CREATE INDEX IF NOT EXISTS tasks_created_by_fk_idx ON public.tasks (created_by);
CREATE INDEX IF NOT EXISTS tasks_org_id_assignee_id_fk_idx ON public.tasks (org_id, assignee_id);
