-- Task child mentions (step 4A of the assistant child-data plan, docs/assistant-privacy.md).
--
-- A staff member @-mentions a camper in a task's title or description. The mention is stored as a reference to the person
-- (people.id), never as text, so the task can show "a camper" to a viewer who may not see child details, and the name to one who
-- may. The permission that decides this, people:read_child_details, is defined in code (libs/domain/src/permissions.ts); role grants
-- are code too, so this migration adds only the storage.
--
-- Rows follow the task: they are readable by the camp's members who can read the board (the same rule as subtasks), written by staff
-- and above, and removed with the task or the person. A mention does not carry the name, so reading the row reveals only an id.

CREATE TABLE public.task_child_mentions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    task_id uuid NOT NULL,
    person_id uuid NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT task_child_mentions_pkey PRIMARY KEY (id),
    CONSTRAINT task_child_mentions_task_person_key UNIQUE (org_id, task_id, person_id),
    CONSTRAINT task_child_mentions_task_fkey FOREIGN KEY (org_id, task_id) REFERENCES public.tasks(org_id, id) ON DELETE CASCADE,
    CONSTRAINT task_child_mentions_person_fkey FOREIGN KEY (org_id, person_id) REFERENCES public.people(org_id, id) ON DELETE CASCADE,
    CONSTRAINT task_child_mentions_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL
);

CREATE INDEX task_child_mentions_task_idx ON public.task_child_mentions USING btree (org_id, task_id);
CREATE INDEX task_child_mentions_person_idx ON public.task_child_mentions USING btree (org_id, person_id);
CREATE INDEX task_child_mentions_created_by_idx ON public.task_child_mentions USING btree (created_by);

ALTER TABLE ONLY public.task_child_mentions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.task_child_mentions ENABLE ROW LEVEL SECURITY;

CREATE POLICY task_child_mentions_member_read ON public.task_child_mentions FOR SELECT TO buxa_app
    USING (((org_id = public.current_org()) AND (public.is_member(org_id) IS NOT NULL)));
CREATE POLICY task_child_mentions_staff_insert ON public.task_child_mentions FOR INSERT TO buxa_app
    WITH CHECK (((org_id = public.current_org()) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role]))));
CREATE POLICY task_child_mentions_staff_delete ON public.task_child_mentions FOR DELETE TO buxa_app
    USING (((org_id = public.current_org()) AND (( SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role]))));

GRANT SELECT, INSERT, DELETE ON TABLE public.task_child_mentions TO buxa_app;
