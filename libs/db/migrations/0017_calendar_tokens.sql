-- One table for calendar feed tokens, instead of two that differ only by owner.
--
-- A row with no user_id is the camp's feed token (camp_calendar_tokens before). A row with a user_id is one teacher's feed token
-- (member_calendar_tokens before). The old tables stay until a later migration drops them. The rules are the same as before, now in one policy:
--   * the camp token is read and rotated by an admin or owner;
--   * a teacher's token is read and rotated only by that teacher.
-- The four SECURITY DEFINER feed functions keep their names and signatures. Only the table they read changes, and each one
-- filters to the kind of token it always handled, so a feed answers exactly as it did.

CREATE TABLE public.calendar_tokens (
    org_id uuid NOT NULL,
    user_id uuid,
    token_hash bytea NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT calendar_tokens_token_hash_check CHECK (octet_length(token_hash) = 32),
    CONSTRAINT calendar_tokens_token_hash_key UNIQUE (token_hash),
    CONSTRAINT calendar_tokens_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.orgs (id) ON DELETE CASCADE,
    CONSTRAINT calendar_tokens_org_id_user_id_fkey FOREIGN KEY (org_id, user_id)
        REFERENCES public.org_members (org_id, user_id) ON DELETE CASCADE
);

-- One camp token per camp, and one token per teacher per camp. The partial indexes are the two ON CONFLICT targets.
CREATE UNIQUE INDEX calendar_tokens_one_camp_idx ON public.calendar_tokens (org_id) WHERE user_id IS NULL;
CREATE UNIQUE INDEX calendar_tokens_one_member_idx ON public.calendar_tokens (org_id, user_id) WHERE user_id IS NOT NULL;

-- The FK on (org_id, user_id) is skipped for camp rows (user_id is null); this index covers the member rows' FK.
-- The foreign-key index test needs an index whose leading columns are the key's columns, and the partial index above qualifies.

INSERT INTO public.calendar_tokens (org_id, user_id, token_hash, created_at)
SELECT org_id, NULL, token_hash, created_at FROM public.camp_calendar_tokens;

INSERT INTO public.calendar_tokens (org_id, user_id, token_hash, created_at)
SELECT org_id, user_id, token_hash, created_at FROM public.member_calendar_tokens;

ALTER TABLE public.calendar_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendar_tokens FORCE ROW LEVEL SECURITY;

CREATE POLICY calendar_tokens_tenant ON public.calendar_tokens TO buxa_app
    USING (((org_id = public.current_org()) AND (
        (user_id IS NULL AND ((SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['admin'::public.org_role, 'owner'::public.org_role])))
        OR (user_id = public.current_user_id()))))
    WITH CHECK (((org_id = public.current_org()) AND (
        (user_id IS NULL AND ((SELECT public.is_member(public.current_org()) AS is_member) = ANY (ARRAY['admin'::public.org_role, 'owner'::public.org_role])))
        OR (user_id = public.current_user_id()))));

GRANT SELECT, INSERT, UPDATE ON TABLE public.calendar_tokens TO buxa_app;

CREATE OR REPLACE FUNCTION public.buxa_calendar_feed_classes(p_hash bytea)
    RETURNS TABLE(id uuid, class_name text, starts_at timestamp with time zone, ends_at timestamp with time zone, location text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT s.id, s.name, s.starts_at, s.ends_at, s.location
    FROM calendar_tokens t
    JOIN orgs o ON o.id = t.org_id AND o.archived_at IS NULL
    JOIN sessions s ON s.org_id = t.org_id
   WHERE t.token_hash = p_hash
     AND t.user_id IS NULL
     AND s.status = 'active'
   ORDER BY s.starts_at, s.id;
$$;

CREATE OR REPLACE FUNCTION public.buxa_camp_for_calendar_token(p_hash bytea)
    RETURNS TABLE(camp_id uuid, camp_name text, camp_timezone text, camp_archived boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT o.id, o.name, o.timezone, o.archived_at IS NOT NULL
    FROM calendar_tokens t JOIN orgs o ON o.id = t.org_id
   WHERE t.token_hash = p_hash
     AND t.user_id IS NULL;
$$;

CREATE OR REPLACE FUNCTION public.buxa_teacher_calendar_feed_classes(p_hash bytea)
    RETURNS TABLE(id uuid, class_name text, starts_at timestamp with time zone, ends_at timestamp with time zone, location text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT s.id, s.name, s.starts_at, s.ends_at, s.location
    FROM calendar_tokens t
    JOIN org_members m ON m.org_id = t.org_id AND m.user_id = t.user_id AND m.role = 'viewer'
    JOIN orgs o ON o.id = t.org_id AND o.archived_at IS NULL
    JOIN people p ON p.org_id = t.org_id AND p.user_id = t.user_id
    JOIN person_roles pr ON pr.org_id = p.org_id AND pr.person_id = p.id AND pr.role = 'instructor'
    JOIN session_instructors si ON si.org_id = p.org_id AND si.person_id = p.id
    JOIN sessions s ON s.org_id = si.org_id AND s.id = si.session_id
   WHERE t.token_hash = p_hash
     AND t.user_id IS NOT NULL
     AND s.status = 'active'
   ORDER BY s.starts_at, s.id;
$$;

CREATE OR REPLACE FUNCTION public.buxa_teacher_for_calendar_token(p_hash bytea)
    RETURNS TABLE(camp_id uuid, camp_name text, camp_archived boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT o.id, o.name, o.archived_at IS NOT NULL
    FROM calendar_tokens t
    JOIN org_members m ON m.org_id = t.org_id AND m.user_id = t.user_id AND m.role = 'viewer'
    JOIN orgs o ON o.id = t.org_id
   WHERE t.token_hash = p_hash
     AND t.user_id IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM people p
         JOIN person_roles r ON r.org_id = p.org_id AND r.person_id = p.id AND r.role = 'instructor'
        WHERE p.org_id = t.org_id AND p.user_id = t.user_id
     );
$$;

-- The old tables are kept for now. A release that is still running may write to them while this migration is live, so they are
-- dropped in a later migration, once the release that used them has stopped (expand, then contract).
