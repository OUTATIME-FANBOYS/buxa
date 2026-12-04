-- Staff board, purge per camp (docs/security.md section 9, docs/phases/05-staff-board.md).
--
-- The purge in 0005, purge_deleted_board_rows(), was a SECURITY DEFINER function owned by the migration login. It deleted rows in
-- every camp at once, so it bypassed row-level security. This migration removes it. The purge now runs camp by camp in the
-- request role (buxa_app, through withOrg), so row-level security applies to every statement. A signed-in admin or owner of the
-- camp is the only identity that may delete a task or a column (tasks_admin_delete, board_columns_admin_delete).
--
-- 1. Drops the bypass function. The DROP removes its grants too. It was never in a release (0005 is on the unmerged branch).
-- 2. buxa_orgs_with_purgeable_board_rows(): lists the camps that have a deleted task or column past the retention, with one
--    active owner or admin of each (user_id is NULL when the camp has none, and the job skips that camp). It returns ids only.
--    It follows buxa_orgs_with_expired_holds (0043): a definer, because a camp cannot be listed under row-level security with no
--    user in context. It is granted to buxa_app only.
-- 3. board_activity.column_id: the column a board activity line names (a column rename, move, add, delete or restore, and a task
--    moved to or created in that column). Lines written before this migration have no column_id, so they cannot be tied to a
--    purged column. Step 5 clears the text of those that name a column.
-- 4. buxa_scrub_purged_board_activity(): when a task or column is purged, removes the title and the detail text from the activity
--    lines that belong to it. The event type, time, camp, board and actor stay. Only an admin or owner of the current camp may
--    call it, and it touches only rows of the current camp whose task or column is deleted past the retention.
-- 5. Activity lines written before column_id existed that name a column cannot be linked to a column, so their text (task_title,
--    detail) is cleared. The verb, time, camp, board, actor and task link stay. Only preview data is affected: no real camp uses it yet.
-- 6. Each purge run writes one audit_log row per camp (action board.purge, no actor: a system job, as in the gate). Its data holds
--    counts only. audit_read lets the camp's admin and owner read it.

-- 1. The bypass. Removed, with its grant.
-- drop-approved: v0.5
DROP FUNCTION IF EXISTS public.purge_deleted_board_rows(interval);

-- 3. The column a line names.
ALTER TABLE public.board_activity ADD COLUMN column_id uuid;
CREATE INDEX board_activity_column_idx ON public.board_activity USING btree (org_id, column_id) WHERE (column_id IS NOT NULL);

-- 5. Lines that name a column but have no column_id: the column verbs, and the task line for a task created in a column ("in <name>").
--    Their text is cleared. The task link (task_id) is kept, so a later purge can still find the line.
UPDATE public.board_activity
   SET task_title = NULL, detail = ''
 WHERE column_id IS NULL
   AND (verb LIKE '%column%' OR (verb = 'created' AND detail LIKE 'in %'));

-- 2. The camps to purge, with one active owner or admin each. Ids only.
CREATE FUNCTION public.buxa_orgs_with_purgeable_board_rows(p_retention interval) RETURNS TABLE(org_id uuid, user_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT e.org_id,
         (SELECT m.user_id FROM org_members m
           WHERE m.org_id = e.org_id AND m.role IN ('owner', 'admin')
             AND (m.expires_at IS NULL OR m.expires_at > now())
           ORDER BY (m.role = 'owner') DESC, m.created_at, m.user_id
           LIMIT 1)
    FROM (SELECT DISTINCT t.org_id FROM tasks t WHERE t.deleted_at IS NOT NULL AND t.deleted_at < now() - p_retention
          UNION
          SELECT DISTINCT c.org_id FROM board_columns c WHERE c.deleted_at IS NOT NULL AND c.deleted_at < now() - p_retention) e
   ORDER BY e.org_id
$$;

REVOKE ALL ON FUNCTION public.buxa_orgs_with_purgeable_board_rows(interval) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_orgs_with_purgeable_board_rows(interval) TO buxa_app;

-- 4. Scrubs the text of the activity lines of purged items, in the current camp only, for an admin or owner only.
CREATE FUNCTION public.buxa_scrub_purged_board_activity(p_task_ids uuid[], p_column_ids uuid[], p_retention interval) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  v_count integer;
BEGIN
  IF public.current_org() IS NULL
     OR COALESCE(public.is_member(public.current_org())::text, '') NOT IN ('admin', 'owner') THEN
    RAISE EXCEPTION 'Only an admin or owner can purge deleted board items.' USING ERRCODE = '42501';
  END IF;

  WITH scrubbed AS (
    UPDATE public.board_activity a
       SET task_title = NULL, detail = ''
     WHERE a.org_id = public.current_org()
       AND (
         a.task_id IN (SELECT t.id FROM public.tasks t
                        WHERE t.org_id = public.current_org() AND t.id = ANY(COALESCE(p_task_ids, '{}'))
                          AND t.deleted_at IS NOT NULL AND t.deleted_at < now() - p_retention)
         OR a.column_id IN (SELECT c.id FROM public.board_columns c
                             WHERE c.org_id = public.current_org() AND c.id = ANY(COALESCE(p_column_ids, '{}'))
                               AND c.deleted_at IS NOT NULL AND c.deleted_at < now() - p_retention)
       )
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_count FROM scrubbed;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.buxa_scrub_purged_board_activity(uuid[], uuid[], interval) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_scrub_purged_board_activity(uuid[], uuid[], interval) TO buxa_app;
