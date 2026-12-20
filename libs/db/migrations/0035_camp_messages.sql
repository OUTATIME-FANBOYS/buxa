-- Camp messages (phase 6, home dashboards: Messages). Numbered 0035 after 0034_session_reminders.sql (on Phase6).
--
-- A message is a short plain-text note an admin or owner posts to one audience: a role ('instructor' or 'guardian') or a class (the
-- class id). Messages are immutable once posted: there is no UPDATE or DELETE grant or policy. camp_message_reads holds one row per
-- user per camp: the time they last opened the home, which decides the "New" tag.
--
-- Row-level security, in plain words:
--   * Insert: only an owner or admin of the camp, and only as themselves (author_user_id must be the signed-in user).
--   * Select, staff: staff, admins and owners of the camp read every message in it (they post and manage them).
--   * Select, everyone else: a camp member reads a message only when its audience matches them:
--       - role 'guardian': the signed-in user is a guardian login of this camp.
--       - role 'instructor': the signed-in user's person holds the instructor role in this camp.
--       - class <id>: the signed-in user's person is an instructor assigned to a meeting of that class (a classes row).
--     A plain viewer with no such link sees no message. A user in another camp sees nothing (org_id = current_org()).
--   * camp_message_reads: a user reads and writes only their own row, in the camp they are signed in to.
-- The audience lookup is a SECURITY DEFINER function (camp_message_viewer) so the policy can read guardian_logins, person_roles,
-- people and session_instructors without those tables' own row-level rules hiding the match. It reads only the signed-in user's rows.

CREATE TABLE public.camp_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    audience_kind text NOT NULL,
    audience_value text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    author_user_id uuid,
    CONSTRAINT camp_messages_pkey PRIMARY KEY (id),
    CONSTRAINT camp_messages_org_id_key UNIQUE (org_id, id),
    CONSTRAINT camp_messages_org_fkey FOREIGN KEY (org_id) REFERENCES public.orgs(id) ON DELETE CASCADE,
    CONSTRAINT camp_messages_author_fkey FOREIGN KEY (author_user_id) REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT camp_messages_title_check CHECK ((length(btrim(title)) >= 1) AND (length(title) <= 120)),
    CONSTRAINT camp_messages_body_check CHECK ((length(btrim(body)) >= 1) AND (length(body) <= 2000)),
    CONSTRAINT camp_messages_audience_kind_check CHECK (audience_kind = ANY (ARRAY['role'::text, 'class'::text])),
    CONSTRAINT camp_messages_audience_check CHECK (
      (audience_kind = 'role'::text AND audience_value = ANY (ARRAY['instructor'::text, 'guardian'::text]))
      OR (audience_kind = 'class'::text AND audience_value ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
    )
);

CREATE INDEX camp_messages_org_created_idx ON public.camp_messages USING btree (org_id, created_at);
CREATE INDEX camp_messages_author_fk_idx ON public.camp_messages USING btree (author_user_id);

CREATE TABLE public.camp_message_reads (
    org_id uuid NOT NULL,
    user_id uuid NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT camp_message_reads_pkey PRIMARY KEY (org_id, user_id),
    CONSTRAINT camp_message_reads_org_fkey FOREIGN KEY (org_id) REFERENCES public.orgs(id) ON DELETE CASCADE,
    CONSTRAINT camp_message_reads_user_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE
);

CREATE INDEX camp_message_reads_user_fk_idx ON public.camp_message_reads USING btree (user_id);

ALTER TABLE ONLY public.camp_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE ONLY public.camp_messages FORCE ROW LEVEL SECURITY;
ALTER TABLE ONLY public.camp_message_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE ONLY public.camp_message_reads FORCE ROW LEVEL SECURITY;

-- What the signed-in user may see in this camp for audience matching. Returns nothing when there is no signed-in user.
CREATE FUNCTION public.camp_message_viewer(p_org uuid)
    RETURNS TABLE(is_guardian boolean, is_instructor boolean, class_ids text[])
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  v_user uuid := public.current_user_id();
BEGIN
  IF v_user IS NULL OR p_org IS DISTINCT FROM public.current_org() THEN
    RETURN QUERY SELECT false, false, ARRAY[]::text[];
    RETURN;
  END IF;

  RETURN QUERY SELECT
    EXISTS (SELECT 1 FROM public.guardian_logins gl WHERE gl.org_id = p_org AND gl.user_id = v_user),
    EXISTS (
      SELECT 1 FROM public.person_roles pr
        JOIN public.people p ON p.org_id = pr.org_id AND p.id = pr.person_id
       WHERE pr.org_id = p_org AND pr.role = 'instructor' AND p.user_id = v_user
    ),
    COALESCE((
      SELECT array_agg(DISTINCT cm.class_id::text)
        FROM public.session_instructors si
        JOIN public.people p ON p.org_id = si.org_id AND p.id = si.person_id
        JOIN public.class_meetings cm ON cm.org_id = si.org_id AND cm.id = si.class_meeting_id
       WHERE si.org_id = p_org AND p.user_id = v_user
    ), ARRAY[]::text[]);
END;
$$;

REVOKE ALL ON FUNCTION public.camp_message_viewer(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.camp_message_viewer(uuid) TO buxa_app;

CREATE POLICY camp_messages_staff_read ON public.camp_messages FOR SELECT TO buxa_app
    USING (org_id = public.current_org() AND public.is_member(org_id) IN ('staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role));

CREATE POLICY camp_messages_audience_read ON public.camp_messages FOR SELECT TO buxa_app
    USING (
      org_id = public.current_org()
      AND public.is_member(org_id) IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.camp_message_viewer(camp_messages.org_id) v
         WHERE (camp_messages.audience_kind = 'role' AND camp_messages.audience_value = 'guardian' AND v.is_guardian)
            OR (camp_messages.audience_kind = 'role' AND camp_messages.audience_value = 'instructor' AND v.is_instructor)
            OR (camp_messages.audience_kind = 'class' AND camp_messages.audience_value = ANY (v.class_ids))
      )
    );

-- Only an admin or owner posts, and only as themselves. There is no UPDATE or DELETE policy, so a message cannot be changed.
CREATE POLICY camp_messages_admin_insert ON public.camp_messages FOR INSERT TO buxa_app
    WITH CHECK (
      org_id = public.current_org()
      AND public.is_member(org_id) IN ('admin'::public.org_role, 'owner'::public.org_role)
      AND author_user_id = public.current_user_id()
    );

CREATE POLICY camp_message_reads_own ON public.camp_message_reads FOR ALL TO buxa_app
    USING (org_id = public.current_org() AND user_id = public.current_user_id() AND public.is_member(org_id) IS NOT NULL)
    WITH CHECK (org_id = public.current_org() AND user_id = public.current_user_id() AND public.is_member(org_id) IS NOT NULL);

GRANT SELECT, INSERT ON TABLE public.camp_messages TO buxa_app;
GRANT SELECT, INSERT, UPDATE ON TABLE public.camp_message_reads TO buxa_app;
