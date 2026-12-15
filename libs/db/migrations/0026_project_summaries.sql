-- Project summaries (docs/agents/AI-AGENTS.md, Work section, "Summary agent"; docs/RELEASE-PLAN.md, Phase 5 MVP).
--
-- A summary is an agent output stored once, so members can read it later without a recompute. Each row records when it was made,
-- which agent made it (agent_key) and which person asked for it (generated_by). The body is the structured summary the agent built
-- from task titles, columns, due dates and activity lines only (libs/domain/src/summary). The agent never changes a task.
--
-- Visibility is the board's own: a summary is readable by exactly the people who can see the project (can_see_project in 0011 and
-- 0013), in the camp the project belongs to. A row is written once and never edited or removed by the app, so the grants give
-- SELECT and INSERT only. Writing needs the same visibility, and generated_by must be the signed-in person.

CREATE TABLE public.project_summaries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    project_id uuid NOT NULL,
    agent_key text NOT NULL,
    generated_at timestamp with time zone DEFAULT now() NOT NULL,
    generated_by uuid,
    body jsonb NOT NULL,
    CONSTRAINT project_summaries_pkey PRIMARY KEY (id),
    CONSTRAINT project_summaries_project_fkey FOREIGN KEY (org_id, project_id) REFERENCES public.boards(org_id, id) ON DELETE CASCADE,
    CONSTRAINT project_summaries_generated_by_fkey FOREIGN KEY (generated_by) REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT project_summaries_agent_key_check CHECK (agent_key ~ '^[a-z][a-z0-9_-]{0,59}$'),
    CONSTRAINT project_summaries_body_check CHECK (jsonb_typeof(body) = 'object' AND octet_length(body::text) <= 65536)
);

ALTER TABLE ONLY public.project_summaries FORCE ROW LEVEL SECURITY;

CREATE INDEX project_summaries_project_idx ON public.project_summaries USING btree (org_id, project_id, generated_at);
CREATE INDEX project_summaries_generated_by_fk_idx ON public.project_summaries USING btree (generated_by);

ALTER TABLE public.project_summaries ENABLE ROW LEVEL SECURITY;

-- Read: the project's visibility, in the current camp, for a camp member. The same test as the board itself.
CREATE POLICY project_summaries_project_read ON public.project_summaries FOR SELECT TO buxa_app
    USING (
        org_id = public.current_org()
        AND public.is_member(org_id) IS NOT NULL
        AND public.can_see_project(project_id)
    );

-- Write: the same visibility, and the row names the signed-in person as the one who asked for it.
CREATE POLICY project_summaries_project_insert ON public.project_summaries FOR INSERT TO buxa_app
    WITH CHECK (
        org_id = public.current_org()
        AND public.is_member(org_id) IS NOT NULL
        AND public.can_see_project(project_id)
        AND generated_by = public.current_user_id()
    );

-- Append-only: no UPDATE or DELETE is granted to the app role.
GRANT SELECT, INSERT ON TABLE public.project_summaries TO buxa_app;
