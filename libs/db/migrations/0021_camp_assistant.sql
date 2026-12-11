-- Camp assistant (docs/specs/agents.md; docs/phases/05-staff-board.md, "AI assistant").
--
-- 1. orgs.assistant_enabled is the per-camp kill switch. It is off until the owner turns it on. Only the camp's owner may change it:
--    a row trigger refuses the change for anyone else, whatever the update policy on orgs allows (admins may update the camp row).
-- 2. assistant_drafts holds one proposed write per row, from the person who asked. A draft is visible only to that person, in that
--    camp (row-level security on the person and the camp). It expires 30 minutes after it is drafted and cannot be confirmed after
--    that. Its status moves once, from pending to a decision: confirmed, changed, refused or expired.
--
-- The audit rows for each decision go to audit_log (the same table as every other action), with the assistant as the actor in data.

ALTER TABLE public.orgs ADD COLUMN assistant_enabled boolean DEFAULT false NOT NULL;

CREATE FUNCTION public.orgs_assistant_owner_only() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF NEW.assistant_enabled IS DISTINCT FROM OLD.assistant_enabled
     AND public.is_member(NEW.id) IS DISTINCT FROM 'owner'::public.org_role THEN
    RAISE EXCEPTION 'Only the camp owner can turn the assistant on or off' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER orgs_assistant_owner_only
    BEFORE UPDATE OF assistant_enabled ON public.orgs
    FOR EACH ROW EXECUTE FUNCTION public.orgs_assistant_owner_only();

GRANT UPDATE (assistant_enabled) ON TABLE public.orgs TO buxa_app;

CREATE TABLE public.assistant_drafts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    user_id uuid NOT NULL,
    request_text text NOT NULL,
    tool text NOT NULL,
    args jsonb NOT NULL,
    preview jsonb NOT NULL,
    status text DEFAULT 'pending' NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    decided_at timestamp with time zone,
    decision_args jsonb,
    result_id text,
    CONSTRAINT assistant_drafts_pkey PRIMARY KEY (id),
    CONSTRAINT assistant_drafts_org_fkey FOREIGN KEY (org_id) REFERENCES public.orgs(id) ON DELETE CASCADE,
    CONSTRAINT assistant_drafts_user_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE,
    CONSTRAINT assistant_drafts_status_check CHECK (status IN ('pending', 'confirmed', 'changed', 'refused', 'expired')),
    CONSTRAINT assistant_drafts_request_check CHECK (length(request_text) BETWEEN 1 AND 4000),
    CONSTRAINT assistant_drafts_tool_check CHECK (length(tool) BETWEEN 1 AND 64),
    CONSTRAINT assistant_drafts_decided_check CHECK ((status = 'pending') = (decided_at IS NULL)),
    CONSTRAINT assistant_drafts_expiry_check CHECK (expires_at > created_at)
);

ALTER TABLE ONLY public.assistant_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE ONLY public.assistant_drafts FORCE ROW LEVEL SECURITY;

CREATE POLICY assistant_drafts_own ON public.assistant_drafts TO buxa_app
    USING (org_id = public.current_org() AND user_id = public.current_user_id())
    WITH CHECK (org_id = public.current_org() AND user_id = public.current_user_id());

GRANT SELECT, INSERT ON TABLE public.assistant_drafts TO buxa_app;
GRANT UPDATE (status, decided_at, decision_args, result_id) ON TABLE public.assistant_drafts TO buxa_app;

CREATE INDEX assistant_drafts_org_fk_idx ON public.assistant_drafts USING btree (org_id);
CREATE INDEX assistant_drafts_user_fk_idx ON public.assistant_drafts USING btree (user_id);
