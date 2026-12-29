-- Family sign-in links (#642). Staff can now create them, so the database tightens who may write them, and accepting one checks
-- that the person may still open the family portal and records the acceptance in the audit log.

-- Only admins and owners create and cancel links: a link opens a household's children's records. Nothing in the running release
-- writes this table, so narrowing the policy breaks no old code.
ALTER POLICY guardian_link_invites_staff ON public.guardian_link_invites
  USING (org_id = public.current_org() AND public.is_member(org_id) IN ('admin', 'owner'))
  WITH CHECK (org_id = public.current_org() AND public.is_member(org_id) IN ('admin', 'owner'));

CREATE OR REPLACE FUNCTION public.buxa_accept_guardian_link_v1(p_hash bytea) RETURNS TABLE(camp_id uuid, guardian_person_id uuid)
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

  -- The household may have changed since the link was made: the person must still be a guardian with a child, in an open camp.
  IF NOT EXISTS (
    SELECT 1
      FROM public.people me
      JOIN public.orgs o ON o.id = me.org_id AND o.archived_at IS NULL
      JOIN public.household_members g ON g.org_id = me.org_id AND g.person_id = me.id AND g.is_guardian
      JOIN public.household_members c ON c.org_id = g.org_id AND c.household_id = g.household_id AND NOT c.is_guardian
      JOIN public.people child ON child.org_id = c.org_id AND child.id = c.person_id AND child.archived_at IS NULL
     WHERE me.org_id = v_invite.org_id AND me.id = v_invite.person_id AND me.archived_at IS NULL
  ) THEN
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

  INSERT INTO public.audit_log (org_id, actor_id, action, entity, entity_id, data)
  VALUES (v_invite.org_id, v_user, 'guardian.link_accept', 'guardian_link_invite', v_invite.id::text,
          jsonb_build_object('personId', v_invite.person_id));

  RETURN QUERY SELECT v_invite.org_id, v_invite.person_id;
END;
$$;
