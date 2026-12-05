-- drop-approved: v0.5
-- The DROP POLICY statements below replace the SELECT and write policies of the staff board tables with policies that call
-- can_see_project. No code refers to a policy by name, so the release that is running keeps working against the new policies.
--
-- Projects with membership access (docs/phases/05-staff-board.md, decisions 5 and 6; docs/adr/0003, decision 1).
--
-- A project is a board. It is private by default: an admin sees every board in the camp; everyone else, owners included, sees a board
-- only when they are a member in project_members. One function, can_see_project(board_id), decides visibility, and every SELECT and
-- write policy for boards, columns, tasks, subtasks, comments and activity calls it. The policies do not repeat the rule.
--
-- person_id holds the camp member's user id (org_members.user_id), the same identity tasks.assignee_id uses. When the person and login
-- split lands (ADR 0003, decision 2), this column moves to people; until then an outside person cannot be a member.
--
-- Backfill (section 4 below): a board gets its creator as a member only when its creator is recorded. Boards created before this
-- migration have no recorded creator unless their 'created board' activity line names one, and they are visible to admins only.
-- Nothing else about existing boards changes.

-- 1. The creator of each board, recorded when the board is created. Nullable: boards created before this migration are backfilled below.
ALTER TABLE public.boards ADD COLUMN created_by uuid;
ALTER TABLE public.boards ADD CONSTRAINT boards_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;

-- 2. Members of a project. role: 'creator' (the person who created the board; always a member, see the domain rule in
-- libs/domain/src/projects) or 'member'. added_by is the person who added this row (null when that person's account is gone).
CREATE TABLE public.project_members (
    org_id uuid NOT NULL,
    board_id uuid NOT NULL,
    person_id uuid NOT NULL,
    role text NOT NULL,
    added_by uuid,
    added_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_members_pkey PRIMARY KEY (board_id, person_id),
    CONSTRAINT project_members_board_fkey FOREIGN KEY (org_id, board_id) REFERENCES public.boards(org_id, id) ON DELETE CASCADE,
    CONSTRAINT project_members_person_fkey FOREIGN KEY (org_id, person_id) REFERENCES public.org_members(org_id, user_id) ON DELETE CASCADE,
    CONSTRAINT project_members_added_by_fkey FOREIGN KEY (added_by) REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT project_members_role_check CHECK (role = ANY (ARRAY['creator'::text, 'member'::text]))
);

ALTER TABLE ONLY public.project_members FORCE ROW LEVEL SECURITY;

-- A project has at most one creator.
CREATE UNIQUE INDEX project_members_one_creator_idx ON public.project_members USING btree (board_id) WHERE (role = 'creator');
CREATE INDEX project_members_person_idx ON public.project_members USING btree (org_id, person_id);

-- 3. Visibility. SECURITY DEFINER, so it reads boards and project_members as the migration owner (which bypasses row-level security,
-- as purge_deleted_board_rows does). Without it, the policies on project_members would call this function, which would read
-- project_members under those same policies. Only an admin sees every board in the camp. An owner is a participant like staff: an
-- owner sees a board only as a member, and so can write to it only as a member. A board in another camp is never visible: the org
-- check uses current_org().
CREATE FUNCTION public.can_see_project(p_board uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.boards b
     WHERE b.id = p_board
       AND b.org_id = public.current_org()
       AND (
         public.is_member(b.org_id) = 'admin'::public.org_role
         OR EXISTS (
           SELECT 1 FROM public.project_members pm
            WHERE pm.org_id = b.org_id AND pm.board_id = b.id AND pm.person_id = public.current_user_id()
         )
       )
  );
$$;

REVOKE ALL ON FUNCTION public.can_see_project(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_see_project(uuid) TO buxa_app;

-- True when the current user created the board. Used only to let a creator write their own first membership row: the new board has no
-- member rows yet, so can_see_project is false for an owner at that moment. SECURITY DEFINER for the same reason as can_see_project.
CREATE FUNCTION public.is_board_creator(p_board uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.boards b
     WHERE b.id = p_board AND b.org_id = public.current_org() AND b.created_by = public.current_user_id()
  );
$$;

REVOKE ALL ON FUNCTION public.is_board_creator(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_board_creator(uuid) TO buxa_app;

-- 4. Backfill. (a) Record the creator of each existing board from its 'created board' activity line, the first one. (b) Make that
-- creator a member, but only when they are still a member of the camp (project_members references org_members). A board whose
-- creator is not recorded, or no longer in the camp, gets no member rows and stays visible to admins and owners only.
UPDATE public.boards b
   SET created_by = c.actor_id
  FROM (
    SELECT DISTINCT ON (board_id) board_id, actor_id
      FROM public.board_activity
     WHERE verb = 'created board' AND actor_id IS NOT NULL
     ORDER BY board_id, at, id
  ) c
 WHERE c.board_id = b.id AND b.created_by IS NULL;

INSERT INTO public.project_members (org_id, board_id, person_id, role, added_by, added_at)
SELECT b.org_id, b.id, b.created_by, 'creator', b.created_by, b.created_at
  FROM public.boards b
  JOIN public.org_members om ON om.org_id = b.org_id AND om.user_id = b.created_by
 WHERE b.created_by IS NOT NULL;

-- 5. Row-level security. Each SELECT policy is replaced by one that calls can_see_project. Write policies follow the same rule where a
-- write must also respect membership (staff writes into a project); admin and owner writes are unchanged.
DROP POLICY boards_member_read ON public.boards;
CREATE POLICY boards_visible_read ON public.boards FOR SELECT TO buxa_app
    USING (((org_id = public.current_org()) AND public.can_see_project(id)));

DROP POLICY board_columns_member_read ON public.board_columns;
CREATE POLICY board_columns_visible_read ON public.board_columns FOR SELECT TO buxa_app
    USING (((org_id = public.current_org()) AND public.can_see_project(board_id)));

DROP POLICY tasks_member_read ON public.tasks;
CREATE POLICY tasks_visible_read ON public.tasks FOR SELECT TO buxa_app
    USING (((org_id = public.current_org()) AND public.can_see_project(board_id)));

DROP POLICY subtasks_member_read ON public.subtasks;
CREATE POLICY subtasks_visible_read ON public.subtasks FOR SELECT TO buxa_app
    USING (EXISTS (
      SELECT 1 FROM public.tasks t
       WHERE t.org_id = subtasks.org_id AND t.id = subtasks.task_id AND public.can_see_project(t.board_id)
    ));

DROP POLICY task_comments_member_read ON public.task_comments;
CREATE POLICY task_comments_visible_read ON public.task_comments FOR SELECT TO buxa_app
    USING (EXISTS (
      SELECT 1 FROM public.tasks t
       WHERE t.org_id = task_comments.org_id AND t.id = task_comments.task_id AND public.can_see_project(t.board_id)
    ));

DROP POLICY board_activity_member_read ON public.board_activity;
CREATE POLICY board_activity_visible_read ON public.board_activity FOR SELECT TO buxa_app
    USING (((org_id = public.current_org()) AND public.can_see_project(board_id)));

-- Write policies that now also respect membership. A staff member can write to a project only when they can see it.
DROP POLICY tasks_staff_insert ON public.tasks;
CREATE POLICY tasks_staff_insert ON public.tasks FOR INSERT TO buxa_app
    WITH CHECK (((org_id = public.current_org()) AND public.can_see_project(board_id) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role]))));

DROP POLICY tasks_staff_update ON public.tasks;
CREATE POLICY tasks_staff_update ON public.tasks FOR UPDATE TO buxa_app
    USING (((org_id = public.current_org()) AND public.can_see_project(board_id) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role]))))
    WITH CHECK (((org_id = public.current_org()) AND public.can_see_project(board_id) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role]))));

DROP POLICY subtasks_staff_insert ON public.subtasks;
CREATE POLICY subtasks_staff_insert ON public.subtasks FOR INSERT TO buxa_app
    WITH CHECK (((org_id = public.current_org()) AND EXISTS (
      SELECT 1 FROM public.tasks t
       WHERE t.org_id = subtasks.org_id AND t.id = subtasks.task_id AND public.can_see_project(t.board_id)
    ) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role]))));

DROP POLICY subtasks_staff_update ON public.subtasks;
CREATE POLICY subtasks_staff_update ON public.subtasks FOR UPDATE TO buxa_app
    USING (((org_id = public.current_org()) AND EXISTS (
      SELECT 1 FROM public.tasks t
       WHERE t.org_id = subtasks.org_id AND t.id = subtasks.task_id AND public.can_see_project(t.board_id)
    ) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role]))))
    WITH CHECK (((org_id = public.current_org()) AND EXISTS (
      SELECT 1 FROM public.tasks t
       WHERE t.org_id = subtasks.org_id AND t.id = subtasks.task_id AND public.can_see_project(t.board_id)
    ) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role]))));

DROP POLICY task_comments_staff_insert ON public.task_comments;
CREATE POLICY task_comments_staff_insert ON public.task_comments FOR INSERT TO buxa_app
    WITH CHECK (((org_id = public.current_org()) AND EXISTS (
      SELECT 1 FROM public.tasks t
       WHERE t.org_id = task_comments.org_id AND t.id = task_comments.task_id AND public.can_see_project(t.board_id)
    ) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role]))));

DROP POLICY board_activity_staff_insert ON public.board_activity;
CREATE POLICY board_activity_staff_insert ON public.board_activity FOR INSERT TO buxa_app
    WITH CHECK (((org_id = public.current_org()) AND public.can_see_project(board_id) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role]))));

-- Membership rows. Anyone who can see a project can read its members. Adding and removing members needs tasks:manage_board (admin and
-- owner). Changing a member's role is not offered, so there is no UPDATE grant. The rule about the creator and the last member is in
-- the domain (libs/domain/src/projects/membership.ts) and is enforced by the repository inside its transaction.
ALTER TABLE public.project_members ENABLE ROW LEVEL SECURITY;
CREATE POLICY project_members_visible_read ON public.project_members FOR SELECT TO buxa_app
    USING (((org_id = public.current_org()) AND public.can_see_project(board_id)));
CREATE POLICY project_members_admin_insert ON public.project_members FOR INSERT TO buxa_app
    WITH CHECK (((org_id = public.current_org()) AND (public.is_member(public.current_org()) IN ('admin'::public.org_role, 'owner'::public.org_role)) AND (
      public.can_see_project(board_id)
      -- The creator's own row, written when the board is made: the board has no members yet, so only the creator check can allow it.
      OR (role = 'creator' AND person_id = public.current_user_id() AND public.is_board_creator(board_id))
    )));
CREATE POLICY project_members_admin_delete ON public.project_members FOR DELETE TO buxa_app
    USING (((org_id = public.current_org()) AND public.can_see_project(board_id) AND (public.is_member(public.current_org()) IN ('admin'::public.org_role, 'owner'::public.org_role))));

-- The request role gets only what the membership rows need.
GRANT SELECT,INSERT,DELETE ON TABLE public.project_members TO buxa_app;

-- Admin and owner writes that were not membership-aware. An admin sees every board, so an admin's writes are unchanged. An owner must
-- be a member of the board to change its columns, its tasks or the board itself. The SELECT policies already hide a board from a
-- non-member, so the update and delete cases are refused by the same rule; the write checks state it outright.
DROP POLICY boards_admin_update ON public.boards;
CREATE POLICY boards_admin_update ON public.boards FOR UPDATE TO buxa_app
    USING (((org_id = public.current_org()) AND public.can_see_project(id) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['admin'::public.org_role, 'owner'::public.org_role]))))
    WITH CHECK (((org_id = public.current_org()) AND public.can_see_project(id) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['admin'::public.org_role, 'owner'::public.org_role]))));

-- Deleting a project: the board permission (admin and owner) and visibility. An admin always sees the board; an owner deletes a
-- project only as a member of it. Staff and viewers never delete a project (they lack the board permission).
DROP POLICY boards_admin_delete ON public.boards;
CREATE POLICY boards_admin_delete ON public.boards FOR DELETE TO buxa_app
    USING (((org_id = public.current_org()) AND public.can_see_project(id) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['admin'::public.org_role, 'owner'::public.org_role]))));

DROP POLICY board_columns_admin_insert ON public.board_columns;
CREATE POLICY board_columns_admin_insert ON public.board_columns FOR INSERT TO buxa_app
    WITH CHECK (((org_id = public.current_org()) AND public.can_see_project(board_id) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['admin'::public.org_role, 'owner'::public.org_role]))));

DROP POLICY board_columns_admin_update ON public.board_columns;
CREATE POLICY board_columns_admin_update ON public.board_columns FOR UPDATE TO buxa_app
    USING (((org_id = public.current_org()) AND public.can_see_project(board_id) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['admin'::public.org_role, 'owner'::public.org_role]))))
    WITH CHECK (((org_id = public.current_org()) AND public.can_see_project(board_id) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['admin'::public.org_role, 'owner'::public.org_role]))));

DROP POLICY board_columns_admin_delete ON public.board_columns;
CREATE POLICY board_columns_admin_delete ON public.board_columns FOR DELETE TO buxa_app
    USING (((org_id = public.current_org()) AND public.can_see_project(board_id) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['admin'::public.org_role, 'owner'::public.org_role]))));

DROP POLICY tasks_admin_delete ON public.tasks;
CREATE POLICY tasks_admin_delete ON public.tasks FOR DELETE TO buxa_app
    USING (((org_id = public.current_org()) AND public.can_see_project(board_id) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['admin'::public.org_role, 'owner'::public.org_role]))));
