-- The reminder job has no signed-in user. This gives it only the camps with a due reminder and, for each, an owner to act as, so
-- the reads and writes that follow stay under that camp's row-level security (as buxa_orgs_with_expired_holds does).

CREATE FUNCTION public.buxa_orgs_with_due_reminders(p_now timestamp with time zone)
    RETURNS TABLE(org_id uuid, user_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT e.org_id, (SELECT m.user_id FROM org_members m
                     WHERE m.org_id = e.org_id AND m.role = 'owner' AND (m.expires_at IS NULL OR m.expires_at > now())
                     ORDER BY m.created_at, m.user_id LIMIT 1)
    FROM (SELECT DISTINCT r.org_id FROM session_reminders r
            JOIN orgs o ON o.id = r.org_id AND o.archived_at IS NULL
           WHERE r.status = 'scheduled' AND r.send_at <= p_now) e
   ORDER BY e.org_id
$$;
REVOKE ALL ON FUNCTION public.buxa_orgs_with_due_reminders(timestamp with time zone) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_orgs_with_due_reminders(timestamp with time zone) TO buxa_app;
