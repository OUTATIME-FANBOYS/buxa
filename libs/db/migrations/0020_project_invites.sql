-- Invite an outside member to a project (issue #475; docs/phases/05-staff-board.md, decision 7; docs/adr/0003, decision 2).
--
-- A project invite is for a person, not for a camp role. It is a new table rather than an extension of member_invites: that table's
-- accept function (baseline) grants the camp viewer role and the instructor role, and requires a phone and a date of birth, which a
-- project invite does not have. Changing that function for project invites would change the teacher path too.
--
-- The invite points at a people row (created when the invite is sent, with the given and family name the staff member typed). On
-- accept, the signed-in login is linked to that person (people.user_id), gets a camp membership row (viewer; project_members needs
-- one, and camp membership stays on the login until ADR 0003 decision 2 moves it), and is added to the project. The membership is
-- written as project_members.person_id = the login's user id, the same identity every other project member uses (migration 0007).
--
-- Only a single-use, unexpired invite can be accepted, and only into the camp it was sent from. Expiry is 7 days from the send or resend.

CREATE TABLE public.project_invites (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    board_id uuid NOT NULL,
    person_id uuid NOT NULL,
    email text NOT NULL,
    token_hash bytea NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone DEFAULT (now() + '7 days'::interval) NOT NULL,
    accepted_at timestamp with time zone,
    accepted_by uuid,
    cancelled_at timestamp with time zone,
    CONSTRAINT project_invites_pkey PRIMARY KEY (id),
    CONSTRAINT project_invites_board_fkey FOREIGN KEY (org_id, board_id) REFERENCES public.boards(org_id, id) ON DELETE CASCADE,
    CONSTRAINT project_invites_person_fkey FOREIGN KEY (org_id, person_id) REFERENCES public.people(org_id, id) ON DELETE CASCADE,
    CONSTRAINT project_invites_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT project_invites_accepted_by_fkey FOREIGN KEY (accepted_by) REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT project_invites_email_check CHECK ((email = lower(email)) AND (POSITION(('@'::text) IN (email)) > 1)),
    CONSTRAINT project_invites_token_hash_check CHECK (octet_length(token_hash) = 32),
    CONSTRAINT project_invites_accepted_pair CHECK ((accepted_at IS NULL) = (accepted_by IS NULL)),
    CONSTRAINT project_invites_not_both CHECK (NOT (accepted_at IS NOT NULL AND cancelled_at IS NOT NULL))
);

ALTER TABLE ONLY public.project_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE ONLY public.project_invites FORCE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX project_invites_token_hash_idx ON public.project_invites USING btree (token_hash);
CREATE INDEX project_invites_board_idx ON public.project_invites USING btree (org_id, board_id) WHERE (accepted_at IS NULL AND cancelled_at IS NULL);
CREATE INDEX project_invites_person_fk_idx ON public.project_invites USING btree (org_id, person_id);
CREATE INDEX project_invites_created_by_fk_idx ON public.project_invites USING btree (created_by);
CREATE INDEX project_invites_accepted_by_fk_idx ON public.project_invites USING btree (accepted_by);

-- Who may invite to a project: an admin or an owner of the camp, or the project's creator. Staff and viewers may not, even on a
-- project they belong to. SECURITY DEFINER, so the check does not depend on the policies of project_members.
CREATE FUNCTION public.can_manage_project_invites(p_board uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.boards b
     WHERE b.id = p_board
       AND b.org_id = public.current_org()
       AND (
         public.is_member(b.org_id) IN ('admin'::public.org_role, 'owner'::public.org_role)
         OR EXISTS (
           SELECT 1 FROM public.project_members pm
            WHERE pm.org_id = b.org_id AND pm.board_id = b.id
              AND pm.person_id = public.current_user_id() AND pm.role = 'creator'
         )
       )
  );
$$;

REVOKE ALL ON FUNCTION public.can_manage_project_invites(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_manage_project_invites(uuid) TO buxa_app;

CREATE POLICY project_invites_manage ON public.project_invites TO buxa_app
    USING (org_id = public.current_org() AND public.can_manage_project_invites(board_id))
    WITH CHECK (org_id = public.current_org() AND public.can_manage_project_invites(board_id));

GRANT SELECT, INSERT ON TABLE public.project_invites TO buxa_app;
GRANT UPDATE (token_hash, expires_at, cancelled_at) ON TABLE public.project_invites TO buxa_app;

-- Accepting a project invite. The signed-in login must have the invited email, the invite must be unused, unexpired and not cancelled,
-- and the person must be unlinked or already linked to this login. When a session is already in a camp, it must be the invite's camp:
-- an invite from camp A is refused in camp B. Errors use the constraint tags that the app maps to a refusal (see PgProjectInviteRepository).
-- The result columns are accepted_org_id and accepted_board_id: named org_id or board_id they would clash with the table columns in the body.
CREATE FUNCTION public.buxa_accept_project_invite(p_hash bytea) RETURNS TABLE(accepted_org_id uuid, accepted_board_id uuid)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  v_user uuid := public.current_user_id();
  v_email text;
  v_invite public.project_invites%ROWTYPE;
  v_person_user uuid;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'This invite cannot be used.' USING ERRCODE = 'P0002', CONSTRAINT = 'invite_unusable';
  END IF;
  SELECT * INTO v_invite FROM public.project_invites i
   WHERE i.token_hash = p_hash AND i.accepted_at IS NULL AND i.cancelled_at IS NULL AND i.expires_at > now()
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This invite cannot be used.' USING ERRCODE = 'P0002', CONSTRAINT = 'invite_unusable';
  END IF;
  IF public.current_org() IS NOT NULL AND public.current_org() IS DISTINCT FROM v_invite.org_id THEN
    RAISE EXCEPTION 'This invite is for another camp.' USING ERRCODE = '42501', CONSTRAINT = 'invite_wrong_camp';
  END IF;
  SELECT u.email INTO v_email FROM public.users u WHERE u.id = v_user;
  IF v_email IS DISTINCT FROM v_invite.email THEN
    RAISE EXCEPTION 'This invite is for another email address.' USING ERRCODE = '42501', CONSTRAINT = 'invite_wrong_email';
  END IF;

  -- The person the invite is for must not belong to another login. A login that already has a different person in this camp is refused.
  SELECT p.user_id INTO v_person_user FROM public.people p WHERE p.org_id = v_invite.org_id AND p.id = v_invite.person_id;
  IF v_person_user IS NOT NULL AND v_person_user IS DISTINCT FROM v_user THEN
    RAISE EXCEPTION 'This invite cannot be used.' USING ERRCODE = 'P0002', CONSTRAINT = 'invite_unusable';
  END IF;
  IF EXISTS (SELECT 1 FROM public.people p
              WHERE p.org_id = v_invite.org_id AND p.user_id = v_user AND p.id <> v_invite.person_id) THEN
    RAISE EXCEPTION 'You are already linked to another person in this camp.' USING ERRCODE = '22023', CONSTRAINT = 'invite_already_linked';
  END IF;

  -- Camp membership first: project_members needs the org_members row. An existing member keeps their role.
  INSERT INTO public.org_members (org_id, user_id, role) VALUES (v_invite.org_id, v_user, 'viewer')
    ON CONFLICT (org_id, user_id) DO NOTHING;

  UPDATE public.people SET user_id = v_user
   WHERE org_id = v_invite.org_id AND id = v_invite.person_id AND user_id IS NULL;

  INSERT INTO public.project_members (org_id, board_id, person_id, role, added_by)
    VALUES (v_invite.org_id, v_invite.board_id, v_user, 'member', v_invite.created_by)
    ON CONFLICT (board_id, person_id) DO NOTHING;

  UPDATE public.project_invites SET accepted_at = now(), accepted_by = v_user WHERE id = v_invite.id;
  INSERT INTO public.audit_log (org_id, actor_id, action, entity, entity_id, data)
    VALUES (v_invite.org_id, v_user, 'project.invite_accept', 'board', v_invite.board_id::text, '{}'::jsonb);

  RETURN QUERY SELECT v_invite.org_id, v_invite.board_id;
END;
$$;

REVOKE ALL ON FUNCTION public.buxa_accept_project_invite(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_accept_project_invite(bytea) TO buxa_app;
