-- Staff board, slice 1 (docs/phases/06-staff-board.md): boards, columns, tasks, subtasks, comments and the board activity log
-- move from the browser into the database, one set per camp (org_id). Row-level security is the same as the other tenant
-- tables: a camp's members read its boards, and the write policies follow the grant matrix in libs/domain/src/permissions.ts
-- (tasks:read viewer and up; tasks:create, update, move and comment staff and up; tasks:manage_board and tasks:delete admin and up).
--
-- PRIVACY: a task holds no children's names, contact details or medical notes. A task is staff work: its title, description,
-- comments and subtasks are free text typed by staff, and the only links to people are the assignee and the author, which are
-- camp members (not campers or guardians). The columns below are the only fields a task has. Do not add a column that could
-- hold a child's details without the privacy review in docs/security.md. The task form (a later slice) must show this guidance.

-- Boards: one per project (the browser's "Project"): a named set of columns.
CREATE TABLE public.boards (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    name text NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    deadline date,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT boards_pkey PRIMARY KEY (id),
    CONSTRAINT boards_org_id_id_key UNIQUE (org_id, id),
    CONSTRAINT boards_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.orgs(id) ON DELETE CASCADE,
    CONSTRAINT boards_name_check CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 120))),
    CONSTRAINT boards_description_check CHECK ((length(description) <= 2000))
);

ALTER TABLE ONLY public.boards FORCE ROW LEVEL SECURITY;

-- Columns of a board, in order. `kind` says what a task in the column means: open, active or done. A task in a done column
-- has completed_at set (the same rule as the browser's updateColumn and moveTask).
CREATE TABLE public.board_columns (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    board_id uuid NOT NULL,
    name text NOT NULL,
    kind text NOT NULL,
    position integer NOT NULL,
    CONSTRAINT board_columns_pkey PRIMARY KEY (id),
    CONSTRAINT board_columns_org_board_id_key UNIQUE (org_id, board_id, id),
    CONSTRAINT board_columns_board_fkey FOREIGN KEY (org_id, board_id) REFERENCES public.boards(org_id, id) ON DELETE CASCADE,
    CONSTRAINT board_columns_name_check CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 60))),
    CONSTRAINT board_columns_kind_check CHECK ((kind = ANY (ARRAY['open'::text, 'active'::text, 'done'::text])))
);

ALTER TABLE ONLY public.board_columns FORCE ROW LEVEL SECURITY;

-- Tasks. `position` orders tasks inside their column (manual order for drag and drop). `archived` keeps the browser's flag.
-- The column must belong to the task's own board, which the composite foreign key enforces. Deleting a column is refused while
-- tasks are in it (the repository moves them first, in the same transaction).
CREATE TABLE public.tasks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    board_id uuid NOT NULL,
    column_id uuid NOT NULL,
    title text NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    priority text DEFAULT 'medium'::text NOT NULL,
    assignee_id uuid,
    start_on date,
    due_on date,
    position double precision NOT NULL,
    archived boolean DEFAULT false NOT NULL,
    completed_at timestamp with time zone,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tasks_pkey PRIMARY KEY (id),
    CONSTRAINT tasks_org_id_id_key UNIQUE (org_id, id),
    CONSTRAINT tasks_board_fkey FOREIGN KEY (org_id, board_id) REFERENCES public.boards(org_id, id) ON DELETE CASCADE,
    CONSTRAINT tasks_column_fkey FOREIGN KEY (org_id, board_id, column_id) REFERENCES public.board_columns(org_id, board_id, id),
    CONSTRAINT tasks_assignee_fkey FOREIGN KEY (org_id, assignee_id) REFERENCES public.org_members(org_id, user_id) ON DELETE SET NULL (assignee_id),
    CONSTRAINT tasks_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT tasks_title_check CHECK (((length(btrim(title)) >= 1) AND (length(btrim(title)) <= 140))),
    CONSTRAINT tasks_description_check CHECK ((length(description) <= 4000)),
    CONSTRAINT tasks_priority_check CHECK ((priority = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text, 'critical'::text]))),
    CONSTRAINT tasks_dates_check CHECK (((start_on IS NULL) OR (due_on IS NULL) OR (due_on >= start_on)))
);

ALTER TABLE ONLY public.tasks FORCE ROW LEVEL SECURITY;

-- Checklist items on a task. `done` is the one thing staff toggle.
CREATE TABLE public.subtasks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    task_id uuid NOT NULL,
    title text NOT NULL,
    done boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT subtasks_pkey PRIMARY KEY (id),
    CONSTRAINT subtasks_task_fkey FOREIGN KEY (org_id, task_id) REFERENCES public.tasks(org_id, id) ON DELETE CASCADE,
    CONSTRAINT subtasks_title_check CHECK (((length(btrim(title)) >= 1) AND (length(btrim(title)) <= 140)))
);

ALTER TABLE ONLY public.subtasks FORCE ROW LEVEL SECURITY;

-- Comments on a task. Written once and not edited: the grants give no UPDATE or DELETE.
CREATE TABLE public.task_comments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    task_id uuid NOT NULL,
    author_id uuid,
    body text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT task_comments_pkey PRIMARY KEY (id),
    CONSTRAINT task_comments_task_fkey FOREIGN KEY (org_id, task_id) REFERENCES public.tasks(org_id, id) ON DELETE CASCADE,
    CONSTRAINT task_comments_author_fkey FOREIGN KEY (org_id, author_id) REFERENCES public.org_members(org_id, user_id) ON DELETE SET NULL (author_id),
    CONSTRAINT task_comments_body_check CHECK (((length(btrim(body)) >= 1) AND (length(body) <= 2000)))
);

ALTER TABLE ONLY public.task_comments FORCE ROW LEVEL SECURITY;

-- The board's activity log: one row for each change, written in the same transaction as the change. It is append-only: the
-- grants give SELECT and INSERT only. task_id is cleared (not the row removed) when its task is deleted, so the history stays.
CREATE TABLE public.board_activity (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    board_id uuid NOT NULL,
    task_id uuid,
    task_title text,
    actor_id uuid,
    verb text NOT NULL,
    detail text DEFAULT ''::text NOT NULL,
    at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT board_activity_pkey PRIMARY KEY (id),
    CONSTRAINT board_activity_board_fkey FOREIGN KEY (org_id, board_id) REFERENCES public.boards(org_id, id) ON DELETE CASCADE,
    CONSTRAINT board_activity_task_fkey FOREIGN KEY (task_id) REFERENCES public.tasks(id) ON DELETE SET NULL,
    CONSTRAINT board_activity_actor_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT board_activity_verb_check CHECK (((length(btrim(verb)) >= 1) AND (length(verb) <= 60))),
    CONSTRAINT board_activity_detail_check CHECK ((length(detail) <= 500))
);

ALTER TABLE ONLY public.board_activity FORCE ROW LEVEL SECURITY;

CREATE INDEX board_columns_board_idx ON public.board_columns USING btree (org_id, board_id, position);
CREATE INDEX tasks_board_column_idx ON public.tasks USING btree (org_id, board_id, column_id, position);
CREATE INDEX subtasks_task_idx ON public.subtasks USING btree (org_id, task_id, created_at);
CREATE INDEX task_comments_task_idx ON public.task_comments USING btree (org_id, task_id, created_at);
CREATE INDEX board_activity_board_idx ON public.board_activity USING btree (org_id, board_id, at);

-- Row-level security. Reads need any camp membership (the grant check for tasks:read is in the service). Writes need the role
-- the action needs: admin and owner for boards, columns and task deletion (tasks:manage_board, tasks:delete); staff and up for
-- tasks, subtasks, comments and activity (tasks:create, update, move, comment).
ALTER TABLE public.boards ENABLE ROW LEVEL SECURITY;
CREATE POLICY boards_member_read ON public.boards FOR SELECT TO buxa_app
    USING (((org_id = public.current_org()) AND (public.is_member(org_id) IS NOT NULL)));
CREATE POLICY boards_admin_insert ON public.boards FOR INSERT TO buxa_app
    WITH CHECK (((org_id = public.current_org()) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['admin'::public.org_role, 'owner'::public.org_role]))));
CREATE POLICY boards_admin_update ON public.boards FOR UPDATE TO buxa_app
    USING (((org_id = public.current_org()) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['admin'::public.org_role, 'owner'::public.org_role]))))
    WITH CHECK (((org_id = public.current_org()) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['admin'::public.org_role, 'owner'::public.org_role]))));
CREATE POLICY boards_admin_delete ON public.boards FOR DELETE TO buxa_app
    USING (((org_id = public.current_org()) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['admin'::public.org_role, 'owner'::public.org_role]))));

ALTER TABLE public.board_columns ENABLE ROW LEVEL SECURITY;
CREATE POLICY board_columns_member_read ON public.board_columns FOR SELECT TO buxa_app
    USING (((org_id = public.current_org()) AND (public.is_member(org_id) IS NOT NULL)));
CREATE POLICY board_columns_admin_insert ON public.board_columns FOR INSERT TO buxa_app
    WITH CHECK (((org_id = public.current_org()) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['admin'::public.org_role, 'owner'::public.org_role]))));
CREATE POLICY board_columns_admin_update ON public.board_columns FOR UPDATE TO buxa_app
    USING (((org_id = public.current_org()) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['admin'::public.org_role, 'owner'::public.org_role]))))
    WITH CHECK (((org_id = public.current_org()) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['admin'::public.org_role, 'owner'::public.org_role]))));
CREATE POLICY board_columns_admin_delete ON public.board_columns FOR DELETE TO buxa_app
    USING (((org_id = public.current_org()) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['admin'::public.org_role, 'owner'::public.org_role]))));

ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
CREATE POLICY tasks_member_read ON public.tasks FOR SELECT TO buxa_app
    USING (((org_id = public.current_org()) AND (public.is_member(org_id) IS NOT NULL)));
CREATE POLICY tasks_staff_insert ON public.tasks FOR INSERT TO buxa_app
    WITH CHECK (((org_id = public.current_org()) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role]))));
CREATE POLICY tasks_staff_update ON public.tasks FOR UPDATE TO buxa_app
    USING (((org_id = public.current_org()) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role]))))
    WITH CHECK (((org_id = public.current_org()) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role]))));
CREATE POLICY tasks_admin_delete ON public.tasks FOR DELETE TO buxa_app
    USING (((org_id = public.current_org()) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['admin'::public.org_role, 'owner'::public.org_role]))));

ALTER TABLE public.subtasks ENABLE ROW LEVEL SECURITY;
CREATE POLICY subtasks_member_read ON public.subtasks FOR SELECT TO buxa_app
    USING (((org_id = public.current_org()) AND (public.is_member(org_id) IS NOT NULL)));
CREATE POLICY subtasks_staff_insert ON public.subtasks FOR INSERT TO buxa_app
    WITH CHECK (((org_id = public.current_org()) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role]))));
CREATE POLICY subtasks_staff_update ON public.subtasks FOR UPDATE TO buxa_app
    USING (((org_id = public.current_org()) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role]))))
    WITH CHECK (((org_id = public.current_org()) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role]))));

ALTER TABLE public.task_comments ENABLE ROW LEVEL SECURITY;
CREATE POLICY task_comments_member_read ON public.task_comments FOR SELECT TO buxa_app
    USING (((org_id = public.current_org()) AND (public.is_member(org_id) IS NOT NULL)));
CREATE POLICY task_comments_staff_insert ON public.task_comments FOR INSERT TO buxa_app
    WITH CHECK (((org_id = public.current_org()) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role]))));

ALTER TABLE public.board_activity ENABLE ROW LEVEL SECURITY;
CREATE POLICY board_activity_member_read ON public.board_activity FOR SELECT TO buxa_app
    USING (((org_id = public.current_org()) AND (public.is_member(org_id) IS NOT NULL)));
CREATE POLICY board_activity_staff_insert ON public.board_activity FOR INSERT TO buxa_app
    WITH CHECK (((org_id = public.current_org()) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role]))));

-- The request role gets only what each table needs. Comments and activity are append-only (no UPDATE or DELETE grant).
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE public.boards TO buxa_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE public.board_columns TO buxa_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE public.tasks TO buxa_app;
GRANT SELECT,INSERT,UPDATE ON TABLE public.subtasks TO buxa_app;
GRANT SELECT,INSERT ON TABLE public.task_comments TO buxa_app;
GRANT SELECT,INSERT ON TABLE public.board_activity TO buxa_app;
