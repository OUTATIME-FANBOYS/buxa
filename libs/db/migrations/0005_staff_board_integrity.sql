-- Staff board, integrity slice (docs/phases/05-staff-board.md, decisions 7 and 8).
--
-- 1. Versions. Boards and columns get a version like tasks have (0003): it starts at 1 and rises by 1 with each saved change, in the
--    same transaction as the write. A rename, move or delete of a column, and a rename or delete of a board, is refused when the
--    version the client sends is stale. Each entity has its own version; a column change does not move its board's version.
-- 2. Soft delete. A task or a column is kept with deleted_at set instead of being removed. Normal reads leave deleted rows out. A
--    restore clears deleted_at within 30 days. purge_deleted_board_rows() removes rows deleted more than 30 days ago; a cron route
--    calls it. Only an admin or owner may set or clear deleted_at: the trigger below refuses it for everyone else, so the staff update
--    policy (which covers tasks and columns for staff) cannot be used to delete.
-- Row-level security and grants are unchanged: the new columns belong to tables the policies already cover.

ALTER TABLE public.boards ADD COLUMN version integer DEFAULT 1 NOT NULL;
ALTER TABLE public.boards ADD CONSTRAINT boards_version_check CHECK (version >= 1);

ALTER TABLE public.board_columns ADD COLUMN version integer DEFAULT 1 NOT NULL;
ALTER TABLE public.board_columns ADD CONSTRAINT board_columns_version_check CHECK (version >= 1);
ALTER TABLE public.board_columns ADD COLUMN deleted_at timestamp with time zone;

ALTER TABLE public.tasks ADD COLUMN deleted_at timestamp with time zone;

CREATE INDEX board_columns_deleted_idx ON public.board_columns USING btree (deleted_at) WHERE (deleted_at IS NOT NULL);
CREATE INDEX tasks_deleted_idx ON public.tasks USING btree (deleted_at) WHERE (deleted_at IS NOT NULL);

-- Only an admin or owner may delete or restore a task or column (tasks:delete and tasks:manage_board). The staff update policy would
-- otherwise let staff set deleted_at, because it covers every column of the row.
CREATE FUNCTION public.kanban_soft_delete_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF NEW.deleted_at IS DISTINCT FROM OLD.deleted_at
     AND COALESCE(public.is_member(NEW.org_id)::text, '') NOT IN ('admin', 'owner') THEN
    RAISE EXCEPTION 'Only an admin or owner can delete or restore this.' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER tasks_soft_delete_guard BEFORE UPDATE ON public.tasks
    FOR EACH ROW EXECUTE FUNCTION public.kanban_soft_delete_guard();
CREATE TRIGGER board_columns_soft_delete_guard BEFORE UPDATE ON public.board_columns
    FOR EACH ROW EXECUTE FUNCTION public.kanban_soft_delete_guard();

-- The purge. It runs as its owner (the migration login), so it removes rows in every camp, which needs a role that bypasses row-level
-- security. A task goes first (its subtasks and comments go with it). A column goes only when no task still refers to it. Each count
-- is the rows removed by this run. Returns zeros when nothing is past the retention.
CREATE FUNCTION public.purge_deleted_board_rows(p_retention interval DEFAULT interval '30 days')
    RETURNS TABLE (tasks_purged integer, columns_purged integer)
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  v_tasks integer;
  v_columns integer;
BEGIN
  WITH gone AS (
    DELETE FROM public.tasks WHERE deleted_at IS NOT NULL AND deleted_at < now() - p_retention RETURNING 1
  )
  SELECT count(*)::integer INTO v_tasks FROM gone;

  WITH gone AS (
    DELETE FROM public.board_columns c
     WHERE c.deleted_at IS NOT NULL AND c.deleted_at < now() - p_retention
       AND NOT EXISTS (SELECT 1 FROM public.tasks t WHERE t.column_id = c.id)
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_columns FROM gone;

  RETURN QUERY SELECT v_tasks, v_columns;
END;
$$;

REVOKE ALL ON FUNCTION public.purge_deleted_board_rows(interval) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.purge_deleted_board_rows(interval) TO buxa_app;
