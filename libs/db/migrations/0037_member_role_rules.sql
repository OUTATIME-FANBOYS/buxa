-- Team access: an admin may change only people strictly below their own access, and may not give access above their own.
-- This is the rule in libs/domain/src/permissions.ts (members:change_role): not_above_target and cannot_grant_above_self. The
-- database function did not enforce it, so a call from the app could do what the screen refused. The signature is unchanged
-- (camp, person, role), so existing grants stay; only the body is replaced.
-- The signed-in user is always read from current_user_id(); the caller cannot name another person as the actor.

CREATE OR REPLACE FUNCTION public.buxa_change_member_role(p_org_id uuid, p_user_id uuid, p_role public.org_role) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  v_actor org_role;
  v_current org_role;
  v_owners int;
  v_actor_id uuid := current_user_id();
BEGIN
  SELECT role INTO v_actor FROM org_members
   WHERE org_id = p_org_id AND user_id = v_actor_id AND (expires_at IS NULL OR expires_at > now());
  IF v_actor IS NULL OR v_actor NOT IN ('admin', 'owner') THEN
    RAISE EXCEPTION 'Only an admin or the owner can change roles' USING ERRCODE = '42501';
  END IF;
  IF v_actor_id = p_user_id THEN
    RAISE EXCEPTION 'You cannot change your own role' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM orgs WHERE id = p_org_id AND archived_at IS NOT NULL) THEN
    RAISE EXCEPTION 'This camp is archived' USING ERRCODE = '42501';
  END IF;

  SELECT role INTO v_current FROM org_members WHERE org_id = p_org_id AND user_id = p_user_id FOR UPDATE;
  IF v_current IS NULL THEN
    RAISE EXCEPTION 'Person not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_actor <> 'owner' AND (v_current = 'owner' OR p_role = 'owner') THEN
    RAISE EXCEPTION 'Only the owner can make or remove an owner' USING ERRCODE = '42501';
  END IF;
  -- Ranks: owner 3, admin 2, staff 1, viewer 0. An admin changes only people below admin, and grants no more than admin.
  IF v_actor <> 'owner' THEN
    IF (CASE v_current WHEN 'owner' THEN 3 WHEN 'admin' THEN 2 WHEN 'staff' THEN 1 ELSE 0 END)
       >= (CASE v_actor WHEN 'owner' THEN 3 WHEN 'admin' THEN 2 ELSE 0 END) THEN
      RAISE EXCEPTION 'You can only change people below your own access' USING ERRCODE = '42501';
    END IF;
    IF (CASE p_role WHEN 'owner' THEN 3 WHEN 'admin' THEN 2 WHEN 'staff' THEN 1 ELSE 0 END)
       > (CASE v_actor WHEN 'owner' THEN 3 WHEN 'admin' THEN 2 ELSE 0 END) THEN
      RAISE EXCEPTION 'You cannot give access above your own' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF v_current = 'owner' AND p_role <> 'owner' THEN
    SELECT count(*) INTO v_owners FROM org_members WHERE org_id = p_org_id AND role = 'owner';
    IF v_owners <= 1 THEN
      RAISE EXCEPTION 'A camp must keep at least one owner' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF v_current = p_role THEN
    RETURN;
  END IF;

  UPDATE org_members SET role = p_role WHERE org_id = p_org_id AND user_id = p_user_id;
  INSERT INTO audit_log (org_id, actor_id, action, entity, entity_id, data)
    VALUES (p_org_id, v_actor_id, 'member.role_change', 'member', p_user_id::text,
            jsonb_build_object('from', v_current, 'to', p_role));
END;
$$;
