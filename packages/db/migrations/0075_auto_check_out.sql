-- Scheduled check-out (apps/server/src/services/attendance/autoCheckOut.ts): at 23:00 camp time every open visit of a camper is
-- closed. The job needs the camps that have such a visit, one member of each (row-level security shows a camp's rows only to its
-- members) and the camp's zone. This definer function returns only those, as the holds job does (migration 0045).

CREATE FUNCTION buxa_camps_with_open_camper_visits()
RETURNS TABLE (org_id uuid, user_id uuid, timezone text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
  SELECT c.org_id,
         (SELECT m.user_id FROM org_members m WHERE m.org_id = c.org_id ORDER BY m.created_at, m.user_id LIMIT 1),
         o.timezone
    FROM (SELECT DISTINCT v.org_id
            FROM check_ins v
            JOIN person_roles r ON r.org_id = v.org_id AND r.person_id = v.person_id
           WHERE v.checked_out_at IS NULL AND r.role = 'camper') c
    JOIN orgs o ON o.id = c.org_id
   ORDER BY c.org_id
$$;

REVOKE ALL ON FUNCTION buxa_camps_with_open_camper_visits() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION buxa_camps_with_open_camper_visits() TO buxa_app;

-- Supabase's API roles must not reach it either (as in migration 0045).
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION buxa_camps_with_open_camper_visits() FROM %I', r);
    END IF;
  END LOOP;
END $$;
