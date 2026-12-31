-- Rules about membership that hold however a row is changed. They are triggers, so every current and later path obeys them.

-- ===== A camp keeps an owner whose access does not end =====

-- Demoting, removing or giving an end date to an owner is refused unless another owner stays with no end date.
CREATE FUNCTION public.org_members_keep_lasting_owner() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  -- The owners are locked, so two owners cannot end each other's access at the same time.
  PERFORM 1 FROM org_members WHERE org_id = OLD.org_id AND role = 'owner' ORDER BY user_id FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM org_members
                  WHERE org_id = OLD.org_id AND user_id <> OLD.user_id AND role = 'owner'
                    AND expires_at IS NULL AND removed_at IS NULL) THEN
    RAISE EXCEPTION 'A camp must keep an owner whose access does not end' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.org_members_keep_lasting_owner() FROM PUBLIC;

CREATE TRIGGER org_members_keep_lasting_owner BEFORE UPDATE OF role, expires_at, removed_at ON public.org_members
  FOR EACH ROW
  WHEN (OLD.role = 'owner' AND OLD.expires_at IS NULL AND OLD.removed_at IS NULL
        AND (NEW.role <> 'owner' OR NEW.expires_at IS NOT NULL OR NEW.removed_at IS NOT NULL))
  EXECUTE FUNCTION public.org_members_keep_lasting_owner();

-- ===== An admin changes the access expiry only of people below admin =====

CREATE OR REPLACE FUNCTION public.buxa_set_member_expiry(p_org_id uuid, p_user_id uuid, p_expires_at timestamp with time zone) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  v_actor org_role;
  v_current org_role;
  v_current_expiry timestamptz;
  v_actor_id uuid := current_user_id();
BEGIN
  SELECT role INTO v_actor FROM org_members
   WHERE org_id = p_org_id AND user_id = v_actor_id AND (expires_at IS NULL OR expires_at > now());
  IF v_actor IS NULL OR v_actor NOT IN ('admin', 'owner') THEN
    RAISE EXCEPTION 'Only an admin or the owner can change access expiry' USING ERRCODE = '42501';
  END IF;
  IF v_actor_id = p_user_id THEN
    RAISE EXCEPTION 'You cannot change your own access expiry' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM orgs WHERE id = p_org_id AND archived_at IS NOT NULL) THEN
    RAISE EXCEPTION 'This camp is archived' USING ERRCODE = '42501';
  END IF;

  SELECT role, expires_at INTO v_current, v_current_expiry FROM org_members
   WHERE org_id = p_org_id AND user_id = p_user_id FOR UPDATE;
  IF v_current IS NULL THEN
    RAISE EXCEPTION 'Person not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_actor <> 'owner' AND v_current = 'owner' THEN
    RAISE EXCEPTION 'Only the owner can change an owner''s access expiry' USING ERRCODE = '42501';
  END IF;
  IF v_actor <> 'owner' AND v_current = 'admin' THEN
    RAISE EXCEPTION 'You can only change people below your own access' USING ERRCODE = '42501';
  END IF;
  IF v_current_expiry IS NOT DISTINCT FROM p_expires_at THEN
    RETURN;
  END IF;

  UPDATE org_members SET expires_at = p_expires_at WHERE org_id = p_org_id AND user_id = p_user_id;
  INSERT INTO audit_log (org_id, actor_id, action, entity, entity_id, data)
    VALUES (p_org_id, v_actor_id,
            CASE WHEN p_expires_at IS NULL THEN 'member.expiry_clear' ELSE 'member.expiry_set' END,
            'member', p_user_id::text,
            jsonb_build_object('from', v_current_expiry, 'to', p_expires_at));
END $$;

-- ===== Losing staff or admin access cancels what that access handed out =====

-- Invites the person created stop working, and the shared links they could see are withdrawn: kiosk links for staff and above, the
-- camp calendar feed and the gate link for admins and the owner. An admin makes new ones.
CREATE FUNCTION public.org_members_withdraw_shared_access() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF NEW.role = 'viewer' THEN
    DELETE FROM member_invites WHERE org_id = NEW.org_id AND created_by = NEW.user_id AND accepted_at IS NULL;
    UPDATE project_invites SET cancelled_at = now()
     WHERE org_id = NEW.org_id AND created_by = NEW.user_id AND accepted_at IS NULL AND cancelled_at IS NULL;
    UPDATE kiosk_links SET revoked_at = now(), revoked_by = current_user_id()
     WHERE org_id = NEW.org_id AND revoked_at IS NULL;
  END IF;
  IF OLD.role IN ('admin', 'owner') AND NEW.role NOT IN ('admin', 'owner') THEN
    DELETE FROM camp_calendar_tokens WHERE org_id = NEW.org_id;
    DELETE FROM camp_gates WHERE org_id = NEW.org_id;
  END IF;
  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION public.org_members_withdraw_shared_access() FROM PUBLIC;

-- Removal always makes the member a viewer, so a role change covers it.
CREATE TRIGGER org_members_withdraw_shared_access AFTER UPDATE OF role ON public.org_members
  FOR EACH ROW
  WHEN (OLD.role <> NEW.role AND (NEW.role = 'viewer' OR (OLD.role IN ('admin', 'owner') AND NEW.role = 'staff')))
  EXECUTE FUNCTION public.org_members_withdraw_shared_access();

-- ===== An invite cannot be accepted into an archived camp =====

CREATE FUNCTION public.member_invites_refuse_archived() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM orgs WHERE id = NEW.org_id AND archived_at IS NOT NULL) THEN
    RAISE EXCEPTION 'This invite cannot be used.' USING ERRCODE = 'P0002', CONSTRAINT = 'invite_unusable';
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.member_invites_refuse_archived() FROM PUBLIC;

CREATE TRIGGER member_invites_refuse_archived BEFORE UPDATE OF accepted_at ON public.member_invites
  FOR EACH ROW WHEN (OLD.accepted_at IS NULL AND NEW.accepted_at IS NOT NULL)
  EXECUTE FUNCTION public.member_invites_refuse_archived();
