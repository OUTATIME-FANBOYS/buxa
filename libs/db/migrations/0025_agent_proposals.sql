-- Agent proposals: the lifecycle and audit trail every agent uses (docs/agents/AI-AGENTS.md, principles 1, 2, 4, 5 and 6;
-- docs/adr/0003, decision 4; Phase 5 MVP row "Proposal lifecycle and audit trail").
--
-- 1. users.is_agent marks an agent account. An agent has no camp membership (org_members) and no person (people), enforced below.
-- 2. orgs.agents_enabled is the per-camp switch, off by default. Only the camp's owner may change it (a trigger, as for the assistant).
-- 3. proposals holds one proposal per row. Its status is stored and moves only along proposed -> approved | rejected | expired and
--    approved -> applied (a trigger refuses every other move). Only an agent account proposes, only while the camp's switch is on,
--    and only a person who may review the kind decides (row-level security). An agent never decides, and nobody decides their own.
-- Expiry: created_at + 14 days, checked on write. The app moves a proposal to expired when it is read after that time.

ALTER TABLE public.users ADD COLUMN is_agent boolean DEFAULT false NOT NULL;

-- 2. The camp switch. Same rule as the camp assistant's kill switch: the owner only, enforced by a trigger.
ALTER TABLE public.orgs ADD COLUMN agents_enabled boolean DEFAULT false NOT NULL;

CREATE FUNCTION public.orgs_agents_owner_only() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF NEW.agents_enabled IS DISTINCT FROM OLD.agents_enabled
     AND public.is_member(NEW.id) IS DISTINCT FROM 'owner'::public.org_role THEN
    RAISE EXCEPTION 'Only the camp owner can turn agents on or off' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER orgs_agents_owner_only
    BEFORE UPDATE OF agents_enabled ON public.orgs
    FOR EACH ROW EXECUTE FUNCTION public.orgs_agents_owner_only();

GRANT UPDATE (agents_enabled) ON TABLE public.orgs TO buxa_app;

-- Reads for the request role. An agent account has no membership, so row-level security would hide its camp row and its own user
-- row. These read only the signed-in user's own flag and the camp set by withOrg; neither takes an id argument.
CREATE FUNCTION public.current_user_is_agent() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT COALESCE((SELECT u.is_agent FROM public.users u WHERE u.id = public.current_user_id()), false)
$$;

CREATE FUNCTION public.agents_enabled_for_camp() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT COALESCE((SELECT o.agents_enabled FROM public.orgs o
                    WHERE o.id = public.current_org() AND public.current_user_id() IS NOT NULL), false)
$$;

REVOKE ALL ON FUNCTION public.current_user_is_agent() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.agents_enabled_for_camp() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_is_agent() TO buxa_app;
GRANT EXECUTE ON FUNCTION public.agents_enabled_for_camp() TO buxa_app;

-- An agent account is not a camp member and holds no person role. Both refusals are triggers on the rows that would make it one.
CREATE FUNCTION public.refuse_agent_person() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF NEW.user_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = NEW.user_id AND u.is_agent) THEN
    RAISE EXCEPTION 'An agent account cannot be a camp member or hold a person role' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.refuse_agent_person() FROM PUBLIC;

CREATE TRIGGER org_members_refuse_agent
    BEFORE INSERT OR UPDATE OF user_id ON public.org_members
    FOR EACH ROW EXECUTE FUNCTION public.refuse_agent_person();

CREATE TRIGGER people_refuse_agent
    BEFORE INSERT OR UPDATE OF user_id ON public.people
    FOR EACH ROW EXECUTE FUNCTION public.refuse_agent_person();

-- 3. The proposals table.
CREATE TABLE public.proposals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    agent_key text NOT NULL,
    proposer_user_id uuid NOT NULL,
    proposer_is_agent boolean DEFAULT true NOT NULL,
    kind text NOT NULL,
    scope_type text NOT NULL,
    scope_id uuid NOT NULL,
    status text DEFAULT 'proposed' NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    decided_by uuid,
    decided_at timestamp with time zone,
    decision_note text,
    applied_at timestamp with time zone,
    CONSTRAINT proposals_pkey PRIMARY KEY (id),
    CONSTRAINT proposals_org_fkey FOREIGN KEY (org_id) REFERENCES public.orgs(id) ON DELETE CASCADE,
    CONSTRAINT proposals_proposer_fkey FOREIGN KEY (proposer_user_id) REFERENCES public.users(id) ON DELETE CASCADE,
    CONSTRAINT proposals_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT proposals_agent_key_check CHECK (agent_key ~ '^[a-z][a-z_]{1,39}$'),
    CONSTRAINT proposals_proposer_is_agent_check CHECK (proposer_is_agent),
    CONSTRAINT proposals_kind_check CHECK (kind IN ('task_triage', 'session_draft')),
    CONSTRAINT proposals_scope_type_check CHECK (scope_type IN ('project', 'session')),
    CONSTRAINT proposals_scope_kind_check CHECK ((kind = 'task_triage' AND scope_type = 'project') OR (kind = 'session_draft' AND scope_type = 'session')),
    CONSTRAINT proposals_status_check CHECK (status IN ('proposed', 'approved', 'rejected', 'expired', 'applied')),
    CONSTRAINT proposals_payload_check CHECK (jsonb_typeof(payload) = 'object' AND pg_column_size(payload) <= 8192),
    CONSTRAINT proposals_expiry_check CHECK (expires_at = created_at + interval '14 days'),
    CONSTRAINT proposals_decided_at_check CHECK ((status IN ('approved', 'rejected', 'applied')) = (decided_at IS NOT NULL)),
    CONSTRAINT proposals_applied_at_check CHECK ((status = 'applied') = (applied_at IS NOT NULL)),
    CONSTRAINT proposals_decision_note_check CHECK (decision_note IS NULL OR length(decision_note) BETWEEN 1 AND 500)
);

ALTER TABLE ONLY public.proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE ONLY public.proposals FORCE ROW LEVEL SECURITY;

-- A camp's owner and admins read every proposal in the camp (the operations section's open question 3 is answered this way for now).
-- A proposer reads its own. Only an owner or admin updates one (a decision or an applied mark).
CREATE POLICY proposals_reviewer_read ON public.proposals FOR SELECT TO buxa_app
    USING (org_id = public.current_org() AND public.is_member(org_id) = ANY (ARRAY['owner'::public.org_role, 'admin'::public.org_role]));

CREATE POLICY proposals_proposer_read ON public.proposals FOR SELECT TO buxa_app
    USING (org_id = public.current_org() AND proposer_user_id = public.current_user_id());

CREATE POLICY proposals_proposer_insert ON public.proposals FOR INSERT TO buxa_app
    WITH CHECK (org_id = public.current_org() AND proposer_user_id = public.current_user_id());

CREATE POLICY proposals_reviewer_update ON public.proposals FOR UPDATE TO buxa_app
    USING (org_id = public.current_org() AND public.is_member(org_id) = ANY (ARRAY['owner'::public.org_role, 'admin'::public.org_role]))
    WITH CHECK (org_id = public.current_org() AND public.is_member(org_id) = ANY (ARRAY['owner'::public.org_role, 'admin'::public.org_role]));

-- An agent account has no membership, so the audit write policy (members only) would refuse its own proposal row. This extra
-- permissive policy lets an agent write only proposal.* rows, as itself, in the camp it is set to. It cannot read the audit log.
CREATE POLICY audit_write_agent ON public.audit_log FOR INSERT TO buxa_app
    WITH CHECK (org_id = public.current_org() AND actor_id = public.current_user_id()
                AND action LIKE 'proposal.%' AND public.current_user_is_agent());

GRANT SELECT, INSERT ON TABLE public.proposals TO buxa_app;
GRANT UPDATE (status, decided_by, decided_at, decision_note, applied_at) ON TABLE public.proposals TO buxa_app;

CREATE INDEX proposals_org_fk_idx ON public.proposals USING btree (org_id);
CREATE INDEX proposals_proposer_fk_idx ON public.proposals USING btree (proposer_user_id);
CREATE INDEX proposals_decided_by_fk_idx ON public.proposals USING btree (decided_by);
CREATE INDEX proposals_open_expiry_idx ON public.proposals USING btree (org_id, expires_at) WHERE status = 'proposed';

-- Write guards. The service checks the same rules first, so these refusals are the backstop for a direct write.
CREATE FUNCTION public.proposals_guard_insert() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF NEW.status <> 'proposed' THEN
    RAISE EXCEPTION 'A proposal starts as proposed' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = NEW.proposer_user_id AND u.is_agent) THEN
    RAISE EXCEPTION 'Only an agent account can propose' USING ERRCODE = '42501';
  END IF;
  IF NOT COALESCE((SELECT o.agents_enabled FROM public.orgs o WHERE o.id = NEW.org_id), false) THEN
    RAISE EXCEPTION 'Agents are turned off for this camp' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION public.proposals_guard_update() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT ((OLD.status = 'proposed' AND NEW.status IN ('approved', 'rejected', 'expired'))
         OR (OLD.status = 'approved' AND NEW.status = 'applied')) THEN
      RAISE EXCEPTION 'A proposal cannot move from % to %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status IN ('approved', 'rejected') THEN
      IF NEW.decided_by IS DISTINCT FROM public.current_user_id() THEN
        RAISE EXCEPTION 'A decision is recorded by the signed-in person' USING ERRCODE = '42501';
      END IF;
      IF EXISTS (SELECT 1 FROM public.users u WHERE u.id = NEW.decided_by AND u.is_agent) THEN
        RAISE EXCEPTION 'An agent account cannot decide a proposal' USING ERRCODE = '42501';
      END IF;
    END IF;
  ELSIF (NEW.decided_by, NEW.decided_at, NEW.decision_note, NEW.applied_at)
        IS DISTINCT FROM (OLD.decided_by, OLD.decided_at, OLD.decision_note, OLD.applied_at) THEN
    RAISE EXCEPTION 'A decision is recorded once' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.proposals_guard_insert() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.proposals_guard_update() FROM PUBLIC;

CREATE TRIGGER proposals_guard_insert
    BEFORE INSERT ON public.proposals
    FOR EACH ROW EXECUTE FUNCTION public.proposals_guard_insert();

CREATE TRIGGER proposals_guard_update
    BEFORE UPDATE ON public.proposals
    FOR EACH ROW EXECUTE FUNCTION public.proposals_guard_update();
