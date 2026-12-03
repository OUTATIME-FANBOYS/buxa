-- Phase 5, slice 2: scheduling resources (inventory pools), bookings and camp rules.
--
-- A pool is a set of identical units (12 canoes). A booking takes some of a pool's units for an interval. A conflict is a moment
-- when the bookings of one pool need more units than the pool holds (docs/phases/05-scheduling.md).
--
-- OVER-CAPACITY IS NOT ENFORCED HERE. There is deliberately no EXCLUDE constraint: an exclusion constraint cannot count quantities
-- (it can only say two rows may not overlap). The check is done in the repository, inside one transaction that first takes a row
-- lock on the pool (SELECT ... FROM scheduling_pools WHERE id = $1 FOR UPDATE), counts the quantities of the overlapping bookings,
-- and refuses or reports the booking. The lock serialises two bookings of the same pool, so two bookings submitted together yield
-- one saved booking and one reported conflict. Do not add an exclusion constraint or a trigger that counts here without revisiting
-- that design.
--
-- Access follows the scheduling permissions in libs/domain/src/permissions.ts:
--   scheduling:read    staff, admin, owner    (viewers and teaching-view people are not granted)
--   scheduling:book    staff, admin, owner    (insert bookings)
--   scheduling:manage  admin, owner           (insert and change pools and rules)
-- Bookings are append-only through the request role: there is no UPDATE or DELETE grant, so a booking is never changed or removed
-- in place. A correction is a new booking, the same way audit_log is append-only.

-- ---------------------------------------------------------------------------
-- Resources (inventory pools)
-- ---------------------------------------------------------------------------

CREATE TABLE public.scheduling_pools (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    name text NOT NULL,
    units integer NOT NULL,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    archived_at timestamp with time zone,
    CONSTRAINT scheduling_pools_pkey PRIMARY KEY (id),
    CONSTRAINT scheduling_pools_org_id_id_key UNIQUE (org_id, id),
    CONSTRAINT scheduling_pools_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.orgs(id) ON DELETE CASCADE,
    CONSTRAINT scheduling_pools_name_check CHECK (length(btrim(name)) >= 1 AND length(btrim(name)) <= 120),
    CONSTRAINT scheduling_pools_units_check CHECK (units > 0),
    CONSTRAINT scheduling_pools_notes_check CHECK (notes IS NULL OR length(notes) <= 500)
);

ALTER TABLE ONLY public.scheduling_pools FORCE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Bookings
-- ---------------------------------------------------------------------------

CREATE TABLE public.scheduling_bookings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    pool_id uuid NOT NULL,
    quantity integer NOT NULL,
    starts_at timestamp with time zone NOT NULL,
    ends_at timestamp with time zone NOT NULL,
    person_id uuid,
    reason text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT scheduling_bookings_pkey PRIMARY KEY (id),
    CONSTRAINT scheduling_bookings_org_id_id_key UNIQUE (org_id, id),
    CONSTRAINT scheduling_bookings_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.orgs(id) ON DELETE CASCADE,
    -- The pool must belong to the same camp as the booking (a plain pool_id reference would not stop a cross-camp pool).
    CONSTRAINT scheduling_bookings_org_id_pool_id_fkey FOREIGN KEY (org_id, pool_id)
        REFERENCES public.scheduling_pools(org_id, id) ON DELETE CASCADE,
    CONSTRAINT scheduling_bookings_org_id_person_id_fkey FOREIGN KEY (org_id, person_id)
        REFERENCES public.people(org_id, id) ON DELETE SET NULL (person_id),
    CONSTRAINT scheduling_bookings_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT scheduling_bookings_quantity_check CHECK (quantity > 0),
    CONSTRAINT scheduling_bookings_times_check CHECK (ends_at > starts_at),
    CONSTRAINT scheduling_bookings_reason_check CHECK (reason IS NULL OR length(reason) <= 500)
);

CREATE INDEX scheduling_bookings_pool_starts_idx ON public.scheduling_bookings USING btree (org_id, pool_id, starts_at);
CREATE INDEX scheduling_bookings_person_idx ON public.scheduling_bookings USING btree (org_id, person_id);

ALTER TABLE ONLY public.scheduling_bookings FORCE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Camp rules (working hours, rest periods, opening hours). The shape of each kind is in libs/domain/src/scheduling/rules.ts;
-- params holds that shape, and the application validates it (libs/contracts). The database checks the kind only.
-- ---------------------------------------------------------------------------

CREATE TABLE public.scheduling_rules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    kind text NOT NULL,
    params jsonb NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT scheduling_rules_pkey PRIMARY KEY (id),
    CONSTRAINT scheduling_rules_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.orgs(id) ON DELETE CASCADE,
    CONSTRAINT scheduling_rules_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT scheduling_rules_kind_check CHECK (kind IN ('working-hours', 'rest-period', 'opening-hours')),
    CONSTRAINT scheduling_rules_params_check CHECK (jsonb_typeof(params) = 'object')
);

ALTER TABLE ONLY public.scheduling_rules FORCE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

ALTER TABLE public.scheduling_pools ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scheduling_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scheduling_rules ENABLE ROW LEVEL SECURITY;

-- Read: staff, admin and owner (scheduling:read). Viewers are not members of this set, so they see nothing.
CREATE POLICY scheduling_pools_read ON public.scheduling_pools FOR SELECT TO buxa_app
  USING (org_id = public.current_org()
    AND (SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['owner'::public.org_role, 'admin'::public.org_role, 'staff'::public.org_role]));
-- Write: admin and owner only (scheduling:manage).
CREATE POLICY scheduling_pools_manage_insert ON public.scheduling_pools FOR INSERT TO buxa_app
  WITH CHECK (org_id = public.current_org()
    AND (SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['owner'::public.org_role, 'admin'::public.org_role]));
CREATE POLICY scheduling_pools_manage_update ON public.scheduling_pools FOR UPDATE TO buxa_app
  USING (org_id = public.current_org()
    AND (SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['owner'::public.org_role, 'admin'::public.org_role]))
  WITH CHECK (org_id = public.current_org()
    AND (SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['owner'::public.org_role, 'admin'::public.org_role]));

-- Bookings: read by staff, admin and owner; insert by the same roles (scheduling:book). No update or delete policy.
CREATE POLICY scheduling_bookings_read ON public.scheduling_bookings FOR SELECT TO buxa_app
  USING (org_id = public.current_org()
    AND (SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['owner'::public.org_role, 'admin'::public.org_role, 'staff'::public.org_role]));
CREATE POLICY scheduling_bookings_book ON public.scheduling_bookings FOR INSERT TO buxa_app
  WITH CHECK (org_id = public.current_org()
    AND (SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['owner'::public.org_role, 'admin'::public.org_role, 'staff'::public.org_role]));

-- Rules: read by staff, admin and owner; change by admin and owner only.
CREATE POLICY scheduling_rules_read ON public.scheduling_rules FOR SELECT TO buxa_app
  USING (org_id = public.current_org()
    AND (SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['owner'::public.org_role, 'admin'::public.org_role, 'staff'::public.org_role]));
CREATE POLICY scheduling_rules_manage_insert ON public.scheduling_rules FOR INSERT TO buxa_app
  WITH CHECK (org_id = public.current_org()
    AND (SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['owner'::public.org_role, 'admin'::public.org_role]));
CREATE POLICY scheduling_rules_manage_update ON public.scheduling_rules FOR UPDATE TO buxa_app
  USING (org_id = public.current_org()
    AND (SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['owner'::public.org_role, 'admin'::public.org_role]))
  WITH CHECK (org_id = public.current_org()
    AND (SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['owner'::public.org_role, 'admin'::public.org_role]));
CREATE POLICY scheduling_rules_manage_delete ON public.scheduling_rules FOR DELETE TO buxa_app
  USING (org_id = public.current_org()
    AND (SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['owner'::public.org_role, 'admin'::public.org_role]));

-- Pools are archived (archived_at), never deleted, so the request role has no DELETE on them. Bookings have no UPDATE or DELETE.
GRANT SELECT, INSERT, UPDATE ON TABLE public.scheduling_pools TO buxa_app;
GRANT SELECT, INSERT ON TABLE public.scheduling_bookings TO buxa_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.scheduling_rules TO buxa_app;
