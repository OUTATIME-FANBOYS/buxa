-- Project access levels: a project member can edit (the default, and what every member has today) or only view.
--
-- 1. project_members.access: 'edit' or 'view'. Existing rows become 'edit', so nothing changes for current projects.
-- 2. can_edit_project(board): the caller can see the project AND is an admin or owner of the camp, or is a project member
--    with access 'edit'. A view-only member can read the project but cannot write to it.
-- 3. The staff write policies that used can_see_project now use can_edit_project. Only the condition's function changes;
--    the role checks around it stay exactly as they were.

ALTER TABLE public.project_members
  ADD COLUMN access text NOT NULL DEFAULT 'edit';

ALTER TABLE public.project_members
  ADD CONSTRAINT project_members_access_check CHECK (access = ANY (ARRAY['edit'::text, 'view'::text]));

CREATE FUNCTION public.can_edit_project(p_board uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT public.can_see_project(p_board) AND (
    (public.is_member(public.current_org()) = ANY (ARRAY['admin'::public.org_role, 'owner'::public.org_role]))
    OR EXISTS (
      SELECT 1 FROM public.project_members pm
       WHERE pm.org_id = public.current_org()
         AND pm.board_id = p_board
         AND pm.person_id = public.current_user_id()
         AND pm.access = 'edit'
    )
  )
$$;

REVOKE ALL ON FUNCTION public.can_edit_project(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_edit_project(uuid) TO buxa_app;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT tablename, policyname, qual, with_check
      FROM pg_policies
     WHERE schemaname = 'public'
       AND policyname IN (
         'tasks_staff_insert', 'tasks_staff_update',
         'subtasks_staff_insert', 'subtasks_staff_update',
         'task_comments_staff_insert', 'board_activity_staff_insert'
       )
  LOOP
    IF r.qual IS NOT NULL THEN
      EXECUTE format(
        'ALTER POLICY %I ON public.%I USING (%s)',
        r.policyname, r.tablename,
        regexp_replace(r.qual, '(public\.)?can_see_project\(', 'public.can_edit_project(', 'g')
      );
    END IF;
    IF r.with_check IS NOT NULL THEN
      EXECUTE format(
        'ALTER POLICY %I ON public.%I WITH CHECK (%s)',
        r.policyname, r.tablename,
        regexp_replace(r.with_check, '(public\.)?can_see_project\(', 'public.can_edit_project(', 'g')
      );
    END IF;
  END LOOP;
END
$$;
