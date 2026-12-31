-- Boundaries that hold for every role: privileged functions read only the real tables, rows stay inside their camp, logins and
-- badge hashes are not readable in bulk, and audit rows and notifications say who really wrote them.

-- ===== Privileged functions read only the real tables =====

-- The application creates no temporary tables. Whoever owns the database keeps the right (the mock-data scripts use it).
DO $$
BEGIN
  EXECUTE format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC', current_database());
END $$;

-- Temporary schema last: when it is not named, Postgres searches it first for tables.
DO $$
DECLARE f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS signature FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace
       AND (p.prosecdef OR EXISTS (SELECT 1 FROM unnest(p.proconfig) c WHERE c LIKE 'search_path=%'))
       AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = pg_catalog, public, pg_temp', f.signature);
  END LOOP;
END $$;

-- ===== A row points only at rows of its own camp =====

-- drop-approved: v0.7.0 (each constraint is added back in the same statement, now including the camp)
ALTER TABLE session_purchases
  DROP CONSTRAINT session_purchases_person_fkey,
  ADD CONSTRAINT session_purchases_person_fkey
    FOREIGN KEY (org_id, person_id) REFERENCES people (org_id, id) ON DELETE CASCADE,
  DROP CONSTRAINT session_purchases_registration_fkey,
  ADD CONSTRAINT session_purchases_registration_fkey
    FOREIGN KEY (org_id, registration_id) REFERENCES registrations (org_id, id) ON DELETE CASCADE;

-- drop-approved: v0.7.0 (added back in the same statement, now including the camp)
ALTER TABLE project_activity
  DROP CONSTRAINT project_activity_task_fkey,
  ADD CONSTRAINT project_activity_task_fkey
    FOREIGN KEY (org_id, task_id) REFERENCES tasks (org_id, id) ON DELETE SET NULL (task_id);

-- The indexes follow the keys. registration_id already has session_purchases_registration_idx (org_id, registration_id).
CREATE INDEX session_purchases_org_id_person_id_fk_idx ON session_purchases (org_id, person_id);
CREATE INDEX project_activity_org_id_task_id_fk_idx ON project_activity (org_id, task_id);
-- drop-approved: v0.7.0 (replaced by the indexes above)
DROP INDEX public.session_purchases_person_id_fk_idx, public.session_purchases_registration_id_fk_idx,
  public.project_activity_task_id_fk_idx;

-- ===== Logins: names for members, email for admins =====

-- The app reads no phone or sign-in identifier of another login, so the request role may not. Email goes through the function.
REVOKE SELECT ON users FROM buxa_app;
GRANT SELECT (id, name, first_name, last_name, clock_format, is_agent, created_at) ON users TO buxa_app;

-- The email of a login of the current camp: the caller's own, or any for an admin or the owner. NULL otherwise.
CREATE FUNCTION public.buxa_member_email(p_user_id uuid) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
  SELECT u.email FROM public.users u
    JOIN public.org_members m ON m.user_id = u.id AND m.org_id = public.current_org()
   WHERE u.id = p_user_id AND public.is_member(m.org_id) IS NOT NULL
     AND (u.id = public.current_user_id() OR public.is_member(m.org_id) IN ('admin', 'owner'))
$$;

-- ===== Badge hashes are matched, not listed =====

-- drop-approved: v0.7.0 (narrows what may be read; no data changes)
REVOKE SELECT (token_hash) ON credentials FROM buxa_app;

-- Who holds the active badge with this hash, for a member who may look people up: an instructor only among the people it reads,
-- and never a volunteer who may not check in.
CREATE FUNCTION public.buxa_badge_holder(p_token_hash bytea) RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
  SELECT c.person_id FROM public.credentials c
   WHERE c.org_id = public.current_org() AND c.token_hash = p_token_hash AND c.revoked_at IS NULL
     AND public.is_member(c.org_id) IS NOT NULL
     AND public.buxa_volunteer_kind(c.org_id) IS DISTINCT FROM 'no_check_in'
     AND (NOT public.buxa_is_instructor() OR c.person_id = ANY (public.buxa_instructor_person_ids()))
$$;

REVOKE ALL ON FUNCTION public.buxa_member_email(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.buxa_badge_holder(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_member_email(uuid) TO buxa_app;
GRANT EXECUTE ON FUNCTION public.buxa_badge_holder(bytea) TO buxa_app;

-- ===== Audit rows name the writer and the time =====

-- A member writes a row in its own name. Only staff and above write one with no actor: the scheduled jobs, which run as such a
-- member and record the system's own work.
ALTER POLICY audit_write ON audit_log
  WITH CHECK (org_id = current_org() AND (SELECT is_member(current_org())) IS NOT NULL
              AND (actor_id = current_user_id()
                   OR (actor_id IS NULL AND (SELECT is_member(current_org())) IN ('staff', 'admin', 'owner'))));

-- Not SECURITY DEFINER: current_user is the writer's role, so the privileged functions and maintenance keep their own times.
CREATE FUNCTION public.audit_log_stamp() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
  IF current_user = 'buxa_app' THEN
    NEW.at := now();
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER audit_log_stamp BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION public.audit_log_stamp();

-- ===== Notifications come from the people whose work notifies =====

-- Audited writes notify (layers/server/src/notifications). Staff and above write any; an instructor's class change writes a
-- schedule notice; anyone else only one to itself.
ALTER POLICY notifications_insert ON notifications
  WITH CHECK (org_id = current_org() AND (SELECT is_member(current_org())) IS NOT NULL
              AND (user_id = current_user_id()
                   OR (SELECT is_member(current_org())) IN ('staff', 'admin', 'owner')
                   OR (kind = 'schedule' AND (SELECT buxa_is_instructor()))));
