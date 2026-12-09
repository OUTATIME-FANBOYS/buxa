-- Board change marker: a revision that only goes up.
--
-- The marker used to count activity lines. Counting is not monotonic: when lines are removed (a board deleted, or a purge), the
-- count can fall or stay equal after a real change, so a screen polling it can miss that change. Every board now carries its own
-- revision, which goes up by one on each write to the board or anything on it, and the time of the last such write.
--
-- Triggers do the counting, not the app, so a write with no activity line (a saved field that writes nothing to the log) still
-- moves the revision. The app's own version checks are unchanged.

ALTER TABLE public.boards
    ADD COLUMN revision bigint NOT NULL DEFAULT 0,
    ADD COLUMN changed_at timestamp with time zone;

-- A write to the board row itself (a rename, a deadline) moves the revision. A bump made by the triggers below sets the revision
-- already, so it is not counted twice.
CREATE FUNCTION public.kanban_board_row_revision() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF NEW.revision = OLD.revision THEN
    NEW.revision := OLD.revision + 1;
    NEW.changed_at := now();
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER boards_revision BEFORE UPDATE ON public.boards
    FOR EACH ROW EXECUTE FUNCTION public.kanban_board_row_revision();

-- Something on a board changed (a row in a table that names its board): bump that board. Runs as the owner, so the bump is not
-- stopped by the caller's row-level security; the caller already passed its own checks to make the change.
CREATE FUNCTION public.kanban_bump_board(p_org uuid, p_board uuid) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  UPDATE public.boards SET revision = revision + 1, changed_at = now()
  WHERE org_id = p_org AND id = p_board AND public.is_member(p_org) IS NOT NULL;
$$;
-- Only the app's role may call it: it is run from the write triggers, never by a person directly.
REVOKE ALL ON FUNCTION public.kanban_bump_board(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.kanban_bump_board(uuid, uuid) TO buxa_app;

CREATE FUNCTION public.kanban_revision_by_board() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  -- A save that changes nothing is not a change.
  IF TG_OP = 'UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    PERFORM public.kanban_bump_board(OLD.org_id, OLD.board_id);
    RETURN OLD;
  END IF;
  PERFORM public.kanban_bump_board(NEW.org_id, NEW.board_id);
  RETURN NEW;
END;
$$;

-- Rows that name their board directly.
CREATE TRIGGER tasks_revision AFTER INSERT OR UPDATE OR DELETE ON public.tasks
    FOR EACH ROW EXECUTE FUNCTION public.kanban_revision_by_board();
CREATE TRIGGER board_columns_revision AFTER INSERT OR UPDATE OR DELETE ON public.board_columns
    FOR EACH ROW EXECUTE FUNCTION public.kanban_revision_by_board();
CREATE TRIGGER project_members_revision AFTER INSERT OR UPDATE OR DELETE ON public.project_members
    FOR EACH ROW EXECUTE FUNCTION public.kanban_revision_by_board();

-- Rows that name a task, which names the board.
CREATE FUNCTION public.kanban_revision_by_task() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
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
  SELECT board_id INTO v_board FROM public.tasks WHERE id = v_task AND org_id = v_org AND public.is_member(v_org) IS NOT NULL;
  IF v_board IS NOT NULL THEN
    PERFORM public.kanban_bump_board(v_org, v_board);
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.kanban_revision_by_task() FROM PUBLIC;

CREATE TRIGGER task_comments_revision AFTER INSERT OR UPDATE OR DELETE ON public.task_comments
    FOR EACH ROW EXECUTE FUNCTION public.kanban_revision_by_task();
CREATE TRIGGER subtasks_revision AFTER INSERT OR UPDATE OR DELETE ON public.subtasks
    FOR EACH ROW EXECUTE FUNCTION public.kanban_revision_by_task();
