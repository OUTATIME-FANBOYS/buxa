-- Parent portal access model (docs/specs/parent-portal.md; docs/adr/0003, point 1 and point 2).
--
-- A parent is a login linked to one people row through guardian_logins, a table of its own. It is not people.user_id: that column
-- has a foreign key to org_members (people_org_member_fk), so using it would give the parent a camp membership, which the spec
-- forbids. A parent sees a child only when the parent's person is a guardian (household_members.is_guardian = true) of a household
-- the child is a non-guardian member of. The rule lives in ONE function, guardian_can_see_person(), and every parent policy calls
-- it. A parent holds no org_members row, so the staff policies (which need is_member) never match a parent and are not widened
-- here: each parent policy is a separate permissive SELECT policy.
--
-- Parents are read-only. No policy here grants INSERT, UPDATE or DELETE to a parent. Badge tokens are never selected by the
-- request role; buxa_guardian_badge_v1 returns the sealed token only for a child the caller guards.
--
-- Account creation is manual and does not depend on email: staff issue a one-time link for a guardian's person row
-- (guardian_link_invites). The parent opens the link while signed in and buxa_accept_guardian_link_v1 links the login to that
-- person, once, before the link expires (7 days). Staff may show the link in person; the link is the secret, so it is stored only
-- as a hash.

-- The login-to-person link for parents. One login guards from one person per camp, and one person has one login per camp.
-- Rows are written only by buxa_accept_guardian_link_v1 (below); staff may read them and nothing else may write them.
CREATE TABLE public.guardian_logins (
    org_id uuid NOT NULL,
    user_id uuid NOT NULL,
    person_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT guardian_logins_pkey PRIMARY KEY (org_id, user_id),
    CONSTRAINT guardian_logins_org_person_key UNIQUE (org_id, person_id),
    CONSTRAINT guardian_logins_person_fkey FOREIGN KEY (org_id, person_id) REFERENCES public.people(org_id, id) ON DELETE CASCADE,
    CONSTRAINT guardian_logins_user_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE,
    CONSTRAINT guardian_logins_org_fkey FOREIGN KEY (org_id) REFERENCES public.orgs(id) ON DELETE CASCADE
);

CREATE INDEX guardian_logins_user_fk_idx ON public.guardian_logins USING btree (user_id);

ALTER TABLE ONLY public.guardian_logins ENABLE ROW LEVEL SECURITY;
ALTER TABLE ONLY public.guardian_logins FORCE ROW LEVEL SECURITY;

CREATE POLICY guardian_logins_own_read ON public.guardian_logins FOR SELECT TO buxa_app
    USING (org_id = public.current_org() AND user_id = public.current_user_id());

CREATE POLICY guardian_logins_staff_read ON public.guardian_logins FOR SELECT TO buxa_app
    USING (org_id = public.current_org() AND public.is_member(org_id) IN ('staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role));

GRANT SELECT ON TABLE public.guardian_logins TO buxa_app;

-- 1. The visibility rule. True when the signed-in login is linked (guardian_logins) to a guardian person, that person is a guardian
--    in a household that the target person is a child (non-guardian member) of, in the current camp, and both people are unarchived.
--    Other guardians are not children, so a parent never sees another parent through this rule.
CREATE FUNCTION public.guardian_can_see_person(p_person uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.guardian_logins gl
      JOIN public.people me
        ON me.org_id = gl.org_id AND me.id = gl.person_id AND me.archived_at IS NULL
      JOIN public.household_members g
        ON g.org_id = me.org_id AND g.person_id = me.id AND g.is_guardian
      JOIN public.household_members c
        ON c.org_id = g.org_id AND c.household_id = g.household_id AND NOT c.is_guardian AND c.person_id = p_person
      JOIN public.people child
        ON child.org_id = c.org_id AND child.id = c.person_id AND child.archived_at IS NULL
     WHERE gl.org_id = public.current_org()
       AND gl.user_id = public.current_user_id()
       AND public.current_user_id() IS NOT NULL
  );
$$;

REVOKE ALL ON FUNCTION public.guardian_can_see_person(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.guardian_can_see_person(uuid) TO buxa_app;

-- 2. Parent read policies. Each one is permissive, so it adds rows for a guardian and nothing else. Staff policies are unchanged.
CREATE POLICY people_guardian_read ON public.people FOR SELECT TO buxa_app
    USING (org_id = public.current_org() AND public.guardian_can_see_person(id));

CREATE POLICY household_members_guardian_read ON public.household_members FOR SELECT TO buxa_app
    USING (org_id = public.current_org() AND public.guardian_can_see_person(person_id));

CREATE POLICY memberships_guardian_read ON public.memberships FOR SELECT TO buxa_app
    USING (org_id = public.current_org() AND public.guardian_can_see_person(person_id));

CREATE POLICY check_ins_guardian_read ON public.check_ins FOR SELECT TO buxa_app
    USING (org_id = public.current_org() AND public.guardian_can_see_person(person_id));

CREATE POLICY enrolments_guardian_read ON public.enrolments FOR SELECT TO buxa_app
    USING (org_id = public.current_org() AND public.guardian_can_see_person(person_id));

-- A class, its meetings and its program (session) are visible to a guardian only while a guarded child is enrolled in the class.
CREATE POLICY classes_guardian_read ON public.classes FOR SELECT TO buxa_app
    USING (
      org_id = public.current_org()
      AND EXISTS (
        SELECT 1 FROM public.enrolments e
         WHERE e.org_id = classes.org_id AND e.class_id = classes.id AND e.status = 'enrolled'
           AND public.guardian_can_see_person(e.person_id)
      )
    );

CREATE POLICY class_meetings_guardian_read ON public.class_meetings FOR SELECT TO buxa_app
    USING (
      org_id = public.current_org()
      AND EXISTS (
        SELECT 1 FROM public.enrolments e
         WHERE e.org_id = class_meetings.org_id AND e.class_meeting_id = class_meetings.id AND e.status = 'enrolled'
           AND public.guardian_can_see_person(e.person_id)
      )
    );

CREATE POLICY sessions_guardian_read ON public.sessions FOR SELECT TO buxa_app
    USING (
      org_id = public.current_org()
      AND EXISTS (
        SELECT 1 FROM public.classes c
         WHERE c.org_id = sessions.org_id AND c.session_id = sessions.id
           AND EXISTS (
             SELECT 1 FROM public.enrolments e
              WHERE e.org_id = c.org_id AND e.class_id = c.id AND e.status = 'enrolled'
                AND public.guardian_can_see_person(e.person_id)
           )
      )
    );

-- Registrations: a guardian sees a registration when it names a guarded child. The file is the child's only when its registration
-- names that child, so other families' files are never returned.
CREATE POLICY registration_classes_guardian_read ON public.registration_classes FOR SELECT TO buxa_app
    USING (org_id = public.current_org() AND public.guardian_can_see_person(person_id));

CREATE POLICY registrations_guardian_read ON public.registrations FOR SELECT TO buxa_app
    USING (
      org_id = public.current_org()
      AND EXISTS (
        SELECT 1 FROM public.registration_classes rc
         WHERE rc.org_id = registrations.org_id AND rc.registration_id = registrations.id
           AND public.guardian_can_see_person(rc.person_id)
      )
    );

CREATE POLICY registration_files_guardian_read ON public.registration_files FOR SELECT TO buxa_app
    USING (
      org_id = public.current_org()
      AND EXISTS (
        SELECT 1 FROM public.registration_classes rc
         WHERE rc.org_id = registration_files.org_id AND rc.registration_id = registration_files.registration_id
           AND public.guardian_can_see_person(rc.person_id)
      )
    );

-- 3. Badge. The request role cannot read the sealed token (0057). This definer returns it only for a child the caller guards, and
--    only the newest live credential. The app decrypts the result for that one child and shows the badge, never the token text.
CREATE FUNCTION public.buxa_guardian_badge_v1(p_person uuid)
    RETURNS TABLE(credential_id uuid, sealed_ciphertext bytea, sealed_iv bytea, sealed_auth_tag bytea)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT c.id, c.token_ciphertext, c.token_iv, c.token_auth_tag
    FROM public.credentials c
   WHERE c.org_id = public.current_org()
     AND c.person_id = p_person
     AND c.revoked_at IS NULL
     AND c.token_ciphertext IS NOT NULL
     AND public.current_user_id() IS NOT NULL
     AND public.guardian_can_see_person(p_person)
   ORDER BY c.issued_at DESC
   LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.buxa_guardian_badge_v1(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_guardian_badge_v1(uuid) TO buxa_app;

-- 4. Which camps a login guards children in, so the app can open a parent session. Returns camp ids and names only.
CREATE FUNCTION public.buxa_guardian_camps_v1() RETURNS TABLE(org_id uuid, org_name text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT DISTINCT o.id, o.name
    FROM public.guardian_logins gl
    JOIN public.people me ON me.org_id = gl.org_id AND me.id = gl.person_id AND me.archived_at IS NULL
    JOIN public.household_members g ON g.org_id = me.org_id AND g.person_id = me.id AND g.is_guardian
    JOIN public.household_members c ON c.org_id = g.org_id AND c.household_id = g.household_id AND NOT c.is_guardian
    JOIN public.people child ON child.org_id = c.org_id AND child.id = c.person_id AND child.archived_at IS NULL
    JOIN public.orgs o ON o.id = gl.org_id AND o.archived_at IS NULL
   WHERE gl.user_id = public.current_user_id()
     AND public.current_user_id() IS NOT NULL;
$$;

REVOKE ALL ON FUNCTION public.buxa_guardian_camps_v1() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_guardian_camps_v1() TO buxa_app;

-- 5. One-time guardian links, issued by staff for a guardian's person row. Only the hash is stored.
CREATE TABLE public.guardian_link_invites (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    person_id uuid NOT NULL,
    token_hash bytea NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone DEFAULT (now() + '7 days'::interval) NOT NULL,
    accepted_at timestamp with time zone,
    accepted_by uuid,
    cancelled_at timestamp with time zone,
    CONSTRAINT guardian_link_invites_pkey PRIMARY KEY (id),
    CONSTRAINT guardian_link_invites_person_fkey FOREIGN KEY (org_id, person_id) REFERENCES public.people(org_id, id) ON DELETE CASCADE,
    CONSTRAINT guardian_link_invites_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT guardian_link_invites_accepted_by_fkey FOREIGN KEY (accepted_by) REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT guardian_link_invites_token_hash_check CHECK (octet_length(token_hash) = 32),
    CONSTRAINT guardian_link_invites_accepted_pair CHECK ((accepted_at IS NULL) = (accepted_by IS NULL)),
    CONSTRAINT guardian_link_invites_not_both CHECK (NOT (accepted_at IS NOT NULL AND cancelled_at IS NOT NULL))
);

ALTER TABLE ONLY public.guardian_link_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE ONLY public.guardian_link_invites FORCE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX guardian_link_invites_token_hash_idx ON public.guardian_link_invites USING btree (token_hash);
CREATE INDEX guardian_link_invites_person_fk_idx ON public.guardian_link_invites USING btree (org_id, person_id);
CREATE INDEX guardian_link_invites_created_by_fk_idx ON public.guardian_link_invites USING btree (created_by);
CREATE INDEX guardian_link_invites_accepted_by_fk_idx ON public.guardian_link_invites USING btree (accepted_by);

-- Staff, admins and owners issue links in their camp. A parent holds no staff role, so a parent cannot see or issue links.
CREATE POLICY guardian_link_invites_staff ON public.guardian_link_invites TO buxa_app
    USING (org_id = public.current_org() AND public.is_member(org_id) IN ('staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role))
    WITH CHECK (org_id = public.current_org() AND public.is_member(org_id) IN ('staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role));

GRANT SELECT, INSERT ON TABLE public.guardian_link_invites TO buxa_app;
GRANT UPDATE (cancelled_at) ON TABLE public.guardian_link_invites TO buxa_app;

-- 6. Accepting a link. The login must be signed in. The link must be unused, unexpired and not cancelled. The person must be
--    unlinked or already linked to this login. The login gets no camp role: it only gains the guardian path above.
CREATE FUNCTION public.buxa_accept_guardian_link_v1(p_hash bytea) RETURNS TABLE(camp_id uuid, guardian_person_id uuid)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  v_user uuid := public.current_user_id();
  v_invite public.guardian_link_invites%ROWTYPE;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Sign in before you open this link' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_invite FROM public.guardian_link_invites WHERE token_hash = p_hash FOR UPDATE;
  IF NOT FOUND OR v_invite.accepted_at IS NOT NULL OR v_invite.cancelled_at IS NOT NULL OR v_invite.expires_at <= now() THEN
    RAISE EXCEPTION 'This link is no longer valid' USING ERRCODE = 'P0002';
  END IF;

  -- One login guards from one person per camp, and one person has one login per camp.
  IF EXISTS (
    SELECT 1 FROM public.guardian_logins gl
     WHERE gl.org_id = v_invite.org_id
       AND ((gl.person_id = v_invite.person_id AND gl.user_id <> v_user)
         OR (gl.user_id = v_user AND gl.person_id <> v_invite.person_id))
  ) THEN
    RAISE EXCEPTION 'This person or login is already linked in this camp' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.guardian_logins (org_id, user_id, person_id)
  VALUES (v_invite.org_id, v_user, v_invite.person_id)
  ON CONFLICT (org_id, user_id) DO NOTHING;

  UPDATE public.guardian_link_invites g
     SET accepted_at = now(), accepted_by = v_user
   WHERE g.id = v_invite.id;

  RETURN QUERY SELECT v_invite.org_id, v_invite.person_id;
END;
$$;

REVOKE ALL ON FUNCTION public.buxa_accept_guardian_link_v1(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_accept_guardian_link_v1(bytea) TO buxa_app;
