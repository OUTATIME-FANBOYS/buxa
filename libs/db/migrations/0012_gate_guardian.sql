-- drop-approved: v0.7.0 (the gate functions keyed by household are replaced by ones keyed by the guardian; no release calls them)
-- Check-in with a family's email belongs to a guardian, not a household. The email typed must be the address on a current
-- guardian's record, a phone shows only the children of the households that guardian guards now, and it stops working when
-- that guardian's access changes.

ALTER TABLE public.gate_verification_codes ADD COLUMN guardian_person_id uuid;
ALTER TABLE public.gate_verification_codes ADD CONSTRAINT gate_verification_codes_guardian_fk
  FOREIGN KEY (org_id, guardian_person_id) REFERENCES public.people (org_id, id) ON DELETE CASCADE;
CREATE INDEX gate_verification_codes_guardian_fk_idx ON public.gate_verification_codes (org_id, guardian_person_id);
ALTER TABLE public.device_tokens ADD COLUMN guardian_person_id uuid;
ALTER TABLE public.device_tokens ADD CONSTRAINT device_tokens_guardian_fk
  FOREIGN KEY (org_id, guardian_person_id) REFERENCES public.people (org_id, id) ON DELETE CASCADE;
CREATE INDEX device_tokens_guardian_fk_idx ON public.device_tokens (org_id, guardian_person_id);

-- Codes and phones from before have no guardian: they end.
UPDATE public.gate_verification_codes SET used_at = now() WHERE used_at IS NULL;
UPDATE public.device_tokens SET revoked_at = now() WHERE revoked_at IS NULL;

CREATE OR REPLACE FUNCTION public.device_tokens_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF OLD.revoked_at IS NOT NULL AND (NEW.revoked_at IS DISTINCT FROM OLD.revoked_at OR NEW.revoked_by IS DISTINCT FROM OLD.revoked_by) THEN
    RAISE EXCEPTION 'A revoked device cannot be reinstated' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.org_id IS DISTINCT FROM OLD.org_id OR NEW.household_id IS DISTINCT FROM OLD.household_id
     OR NEW.guardian_person_id IS DISTINCT FROM OLD.guardian_person_id
     OR NEW.token_hash IS DISTINCT FROM OLD.token_hash OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
    RAISE EXCEPTION 'A device token identity cannot be changed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

-- Internal. One household of a current guardian (for lists and records), or NULL when the person is no guardian now.
CREATE FUNCTION public.buxa_gate_guardian_household(p_org uuid, p_person uuid) RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT g.household_id
    FROM household_members g
    JOIN people p ON p.org_id = g.org_id AND p.id = g.person_id AND p.archived_at IS NULL
   WHERE g.org_id = p_org AND g.person_id = p_person AND g.is_guardian
     AND (p_org = current_org() OR current_org() IS NULL)
   ORDER BY g.household_id
   LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.buxa_gate_guardian_household(uuid, uuid) FROM PUBLIC;

-- The current guardian with this address in the camp. An address is one person's in a camp.
CREATE FUNCTION public.buxa_gate_guardian_for_email_v2(p_email text) RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT p.id FROM people p
   WHERE p.org_id = current_org() AND lower(btrim(p.email)) = lower(btrim(p_email))
     AND buxa_gate_guardian_household(p.org_id, p.id) IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.buxa_gate_guardian_for_email_v2(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_gate_guardian_for_email_v2(text) TO buxa_app;

CREATE FUNCTION public.buxa_gate_issue_code_v2(p_guardian uuid, p_purpose text, p_code_hash bytea, p_cooldown_seconds integer, p_ttl_seconds integer) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  v_org uuid := current_org();
  v_user uuid := current_user_id();
  v_role org_role := is_member(current_org());
  v_household uuid;
BEGIN
  v_household := buxa_gate_guardian_household(v_org, p_guardian);
  IF v_org IS NULL OR v_household IS NULL THEN
    RETURN 'refused';
  END IF;
  IF p_purpose = 'desk' AND (v_user IS NULL OR v_role IS NULL OR v_role NOT IN ('owner', 'admin', 'staff')) THEN
    RETURN 'refused';
  END IF;
  -- The wait is per purpose: requests at the public gate never hold up the desk.
  IF EXISTS (
    SELECT 1 FROM gate_verification_codes c
     WHERE c.org_id = v_org AND c.guardian_person_id = p_guardian AND c.purpose = p_purpose
       AND c.created_at > now() - make_interval(secs => p_cooldown_seconds)
  ) THEN
    RETURN 'cooldown';
  END IF;

  UPDATE gate_verification_codes c SET used_at = now()
   WHERE c.org_id = v_org AND c.guardian_person_id = p_guardian AND c.purpose = p_purpose AND c.used_at IS NULL;

  INSERT INTO gate_verification_codes (org_id, household_id, guardian_person_id, purpose, code_hash, expires_at, requested_by)
  VALUES (v_org, v_household, p_guardian, p_purpose, p_code_hash, now() + make_interval(secs => p_ttl_seconds), v_user);

  INSERT INTO audit_log (org_id, actor_id, action, entity, entity_id, data)
  VALUES (v_org, v_user, 'gate.code_request', 'household', v_household::text, jsonb_build_object('purpose', p_purpose));

  RETURN 'issued';
END $$;
REVOKE ALL ON FUNCTION public.buxa_gate_issue_code_v2(uuid, text, bytea, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_gate_issue_code_v2(uuid, text, bytea, integer, integer) TO buxa_app;

CREATE FUNCTION public.buxa_gate_consume_code_v2(p_guardian uuid, p_purpose text, p_code_hash bytea, p_max_attempts integer) RETURNS TABLE(outcome text, code_id uuid)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  v_org uuid := current_org();
  v_user uuid := current_user_id();
  v_role org_role := is_member(current_org());
  c RECORD;
  v_result text := 'refused';
  v_code uuid;
  v_household uuid;
  v_attempts integer;
BEGIN
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'No camp is set for this request' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_purpose = 'desk' AND (v_user IS NULL OR v_role IS NULL OR v_role NOT IN ('owner', 'admin', 'staff')) THEN
    RAISE EXCEPTION 'The desk check-in needs a staff member' USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_household := buxa_gate_guardian_household(v_org, p_guardian);
  IF v_household IS NOT NULL THEN
    SELECT x.id, x.code_hash, x.attempts, x.expires_at INTO c
      FROM gate_verification_codes x
     WHERE x.org_id = v_org AND x.guardian_person_id = p_guardian AND x.purpose = p_purpose AND x.used_at IS NULL
     ORDER BY x.created_at DESC
     LIMIT 1
       FOR UPDATE;

    IF FOUND THEN
      v_code := c.id;
      IF c.expires_at <= now() OR c.attempts >= p_max_attempts THEN
        UPDATE gate_verification_codes SET used_at = now() WHERE id = c.id;
        v_result := 'refused';
      ELSIF c.code_hash = p_code_hash THEN
        UPDATE gate_verification_codes SET used_at = now(), verified = true, attempts = c.attempts + 1 WHERE id = c.id;
        v_result := 'ok';
      ELSE
        v_attempts := c.attempts + 1;
        IF v_attempts >= p_max_attempts THEN
          UPDATE gate_verification_codes SET attempts = v_attempts, used_at = now() WHERE id = c.id;
          v_result := 'void';
        ELSE
          UPDATE gate_verification_codes SET attempts = v_attempts WHERE id = c.id;
          v_result := 'wrong';
        END IF;
      END IF;
    END IF;
  END IF;

  INSERT INTO audit_log (org_id, actor_id, action, entity, entity_id, data)
  VALUES (
    v_org, v_user, 'gate.verify',
    CASE WHEN v_household IS NULL THEN 'camp' ELSE 'household' END,
    COALESCE(v_household::text, v_org::text),
    jsonb_build_object('purpose', p_purpose, 'outcome', v_result)
  );

  outcome := v_result;
  code_id := CASE WHEN v_result = 'ok' THEN v_code ELSE NULL END;
  RETURN NEXT;
END $$;
REVOKE ALL ON FUNCTION public.buxa_gate_consume_code_v2(uuid, text, bytea, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_gate_consume_code_v2(uuid, text, bytea, integer) TO buxa_app;

CREATE FUNCTION public.buxa_gate_issue_device_v2(p_code_id uuid, p_guardian uuid, p_token_hash bytea)
    RETURNS TABLE(device_id uuid, expires_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  v_org uuid := current_org();
  v_household uuid;
  v_season timestamptz;
  v_expires timestamptz;
  v_id uuid;
BEGIN
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'No camp is set for this request' USING ERRCODE = 'insufficient_privilege';
  END IF;
  v_household := buxa_gate_guardian_household(v_org, p_guardian);
  PERFORM 1 FROM gate_verification_codes c
   WHERE c.id = p_code_id AND c.org_id = v_org AND c.guardian_person_id = p_guardian AND c.purpose = 'gate'
     AND c.verified AND NOT c.device_issued AND c.used_at > now() - interval '5 minutes'
     FOR UPDATE;
  IF NOT FOUND OR v_household IS NULL THEN
    RAISE EXCEPTION 'No verified code for this device' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT max(s.ends_at) INTO v_season FROM class_days s WHERE s.org_id = v_org;
  v_expires := CASE WHEN v_season IS NOT NULL AND v_season > now() THEN v_season ELSE now() + interval '180 days' END;

  INSERT INTO device_tokens (org_id, household_id, guardian_person_id, token_hash, expires_at)
  VALUES (v_org, v_household, p_guardian, p_token_hash, v_expires)
  RETURNING id INTO v_id;

  UPDATE gate_verification_codes SET device_issued = true WHERE id = p_code_id;

  INSERT INTO audit_log (org_id, actor_id, action, entity, entity_id, data)
  VALUES (v_org, NULL, 'gate.device_issue', 'device', v_id::text, jsonb_build_object('householdId', v_household));

  device_id := v_id;
  expires_at := v_expires;
  RETURN NEXT;
END $$;
REVOKE ALL ON FUNCTION public.buxa_gate_issue_device_v2(uuid, uuid, bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_gate_issue_device_v2(uuid, uuid, bytea) TO buxa_app;

CREATE OR REPLACE FUNCTION public.buxa_gate_device_v1(p_token_hash bytea) RETURNS TABLE(device_id uuid, org_id uuid, household_id uuid, expires_at timestamp with time zone, camp_name text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT d.id, d.org_id, d.household_id, d.expires_at, o.name
    FROM device_tokens d JOIN orgs o ON o.id = d.org_id
   WHERE d.token_hash = p_token_hash AND d.revoked_at IS NULL AND d.expires_at > now() AND o.archived_at IS NULL
     AND d.guardian_person_id IS NOT NULL;
$$;

-- The guardian's own children booked today: the children of every household they guard now, and nobody else.
DROP FUNCTION public.buxa_booked_today(uuid, uuid);
CREATE FUNCTION public.buxa_booked_today(p_org uuid, p_guardian uuid)
    RETURNS TABLE(person_id uuid, given_name text, family_name text, session_id uuid, session_name text, on_site boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT DISTINCT p.id, p.given_name, p.family_name, c.id, c.name,
         EXISTS (SELECT 1 FROM check_ins ci WHERE ci.org_id = p.org_id AND ci.person_id = p.id AND ci.checked_out_at IS NULL)
    FROM people me
    JOIN household_members g ON g.org_id = me.org_id AND g.person_id = me.id AND g.is_guardian
    JOIN household_members hm ON hm.org_id = g.org_id AND hm.household_id = g.household_id AND NOT hm.is_guardian
    JOIN people p ON p.org_id = hm.org_id AND p.id = hm.person_id AND p.archived_at IS NULL AND buxa_is_minor(p.date_of_birth)
    JOIN enrolments e ON e.org_id = p.org_id AND e.person_id = p.id AND e.status = 'enrolled'
    JOIN class_days s ON s.org_id = e.org_id AND s.id = e.class_day_id
                   AND s.status = 'active' AND NOT s.dates_outside_session
    JOIN sessions c ON c.org_id = s.org_id AND c.id = s.session_id AND c.status = 'live' AND c.archived_at IS NULL
    JOIN orgs o ON o.id = me.org_id
   WHERE me.org_id = p_org AND me.id = p_guardian AND me.archived_at IS NULL
     AND (s.starts_at AT TIME ZONE o.timezone)::date = (now() AT TIME ZONE o.timezone)::date;
$$;
REVOKE ALL ON FUNCTION public.buxa_booked_today(uuid, uuid) FROM PUBLIC;

DROP FUNCTION public.buxa_desk_children_v1(uuid);
CREATE FUNCTION public.buxa_desk_children_v2(p_guardian uuid)
    RETURNS TABLE(person_id uuid, given_name text, family_name text, session_id uuid, session_name text, on_site boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT b.person_id, b.given_name, b.family_name, b.session_id, b.session_name, b.on_site
    FROM buxa_booked_today(current_org(), p_guardian) b
   WHERE (SELECT is_member(current_org())) IN ('owner', 'admin', 'staff');
$$;
REVOKE ALL ON FUNCTION public.buxa_desk_children_v2(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_desk_children_v2(uuid) TO buxa_app;

CREATE OR REPLACE FUNCTION public.buxa_gate_children_v1(p_token_hash bytea) RETURNS TABLE(person_id uuid, given_name text, family_name text, session_id uuid, session_name text, on_site boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT b.person_id, b.given_name, b.family_name, b.session_id, b.session_name, b.on_site
    FROM device_tokens d
    JOIN orgs o ON o.id = d.org_id AND o.archived_at IS NULL
    CROSS JOIN LATERAL buxa_booked_today(d.org_id, d.guardian_person_id) b
   WHERE d.token_hash = p_token_hash AND d.revoked_at IS NULL AND d.expires_at > now();
$$;

CREATE OR REPLACE FUNCTION public.buxa_gate_check_in_v1(p_token_hash bytea, p_person_id uuid, p_session_id uuid, p_at timestamp with time zone) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  d RECORD;
  b RECORD;
  v_unassigned boolean;
BEGIN
  SELECT x.org_id, x.guardian_person_id INTO d
    FROM device_tokens x JOIN orgs o ON o.id = x.org_id
   WHERE x.token_hash = p_token_hash AND x.revoked_at IS NULL AND x.expires_at > now() AND o.archived_at IS NULL;
  IF NOT FOUND THEN
    RETURN 'refused';
  END IF;

  SELECT bt.on_site INTO b
    FROM buxa_booked_today(d.org_id, d.guardian_person_id) bt
   WHERE bt.person_id = p_person_id AND bt.session_id = p_session_id
   LIMIT 1;
  IF NOT FOUND THEN
    RETURN 'not_booked';
  END IF;
  IF b.on_site THEN
    RETURN 'already_on_site';
  END IF;

  v_unassigned := NOT EXISTS (
    SELECT 1 FROM assignments a
     WHERE a.org_id = d.org_id AND a.session_id = p_session_id AND a.person_id = p_person_id AND a.active
  );

  BEGIN
    INSERT INTO check_ins (org_id, person_id, checked_in_at, checked_in_by, method, session_id, session_unassigned)
    VALUES (d.org_id, p_person_id, p_at, NULL, 'qr', p_session_id, v_unassigned);
  EXCEPTION WHEN unique_violation THEN
    RETURN 'already_on_site';
  END;

  INSERT INTO audit_log (org_id, actor_id, action, entity, entity_id, data)
  VALUES (d.org_id, NULL, 'attendance.check_in', 'person', p_person_id::text,
          jsonb_build_object('via', 'gate', 'sessionId', p_session_id, 'sessionUnassigned', v_unassigned));

  RETURN 'ok';
END $$;

-- The tablet kiosk reads the same list, through the guardian of the phone that asked for the code.
CREATE OR REPLACE FUNCTION public.buxa_kiosk_issue_code_v1(p_phone_hash bytea, p_device_hash bytea, p_code_hash bytea, p_ttl_seconds integer)
    RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  k RECORD;
  d RECORD;
  v_id uuid;
BEGIN
  SELECT x.id, x.org_id, x.session_id INTO k FROM kiosk_links x WHERE x.phone_hash = p_phone_hash FOR UPDATE;
  IF NOT FOUND OR NOT buxa_kiosk_link_live(k.id) THEN
    RETURN 'refused';
  END IF;
  SELECT t.id, t.household_id, t.guardian_person_id INTO d FROM device_tokens t
   WHERE t.token_hash = p_device_hash AND t.org_id = k.org_id AND t.revoked_at IS NULL AND t.expires_at > now();
  IF NOT FOUND THEN
    RETURN 'refused';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM buxa_booked_today(k.org_id, d.guardian_person_id) b WHERE b.session_id = k.session_id) THEN
    RETURN 'nothing';
  END IF;

  DELETE FROM kiosk_codes c WHERE c.link_id = k.id AND c.created_at < now() - interval '1 day';
  UPDATE kiosk_codes c SET used_at = now()
   WHERE c.link_id = k.id AND c.used_at IS NULL AND (c.household_id = d.household_id OR c.expires_at <= now());

  BEGIN
    INSERT INTO kiosk_codes (org_id, link_id, household_id, device_id, code_hash, expires_at)
    VALUES (k.org_id, k.id, d.household_id, d.id, p_code_hash,
            now() + make_interval(secs => LEAST(GREATEST(p_ttl_seconds, 1), 120)))
    RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    RETURN 'collision';
  END;

  INSERT INTO audit_log (org_id, actor_id, action, entity, entity_id, data)
  VALUES (k.org_id, NULL, 'kiosk.code_issue', 'household', d.household_id::text,
          jsonb_build_object('linkId', k.id, 'sessionId', k.session_id, 'deviceId', d.id));
  RETURN 'issued';
END $$;

DROP FUNCTION public.buxa_kiosk_grant(bytea, bytea);
CREATE FUNCTION public.buxa_kiosk_grant(p_kiosk_hash bytea, p_grant_hash bytea)
    RETURNS TABLE(code_id uuid, org_id uuid, link_id uuid, session_id uuid, guardian_person_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT c.id, k.org_id, k.id, k.session_id, t.guardian_person_id
    FROM kiosk_codes c
    JOIN kiosk_links k ON k.org_id = c.org_id AND k.id = c.link_id
    JOIN device_tokens t ON t.org_id = c.org_id AND t.id = c.device_id AND t.revoked_at IS NULL AND t.expires_at > now()
   WHERE c.grant_hash = p_grant_hash AND k.kiosk_hash = p_kiosk_hash
     AND c.grant_expires_at > now() AND c.closed_at IS NULL AND buxa_kiosk_link_live(k.id)
$$;
REVOKE ALL ON FUNCTION public.buxa_kiosk_grant(bytea, bytea) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.buxa_kiosk_children_v1(p_kiosk_hash bytea, p_grant_hash bytea)
    RETURNS TABLE(person_id uuid, given_name text, family_initial text, on_site boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT b.person_id, b.given_name, left(btrim(b.family_name), 1), b.on_site
    FROM buxa_kiosk_grant(p_kiosk_hash, p_grant_hash) g
    CROSS JOIN LATERAL buxa_booked_today(g.org_id, g.guardian_person_id) b
   WHERE b.session_id = g.session_id
   ORDER BY b.given_name, b.person_id
$$;

CREATE OR REPLACE FUNCTION public.buxa_kiosk_check_in_v1(p_kiosk_hash bytea, p_grant_hash bytea, p_person_id uuid, p_at timestamp with time zone)
    RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  g RECORD;
  b RECORD;
  v_unassigned boolean;
BEGIN
  SELECT * INTO g FROM buxa_kiosk_grant(p_kiosk_hash, p_grant_hash);
  IF NOT FOUND THEN
    RETURN 'refused';
  END IF;
  SELECT bt.on_site INTO b FROM buxa_booked_today(g.org_id, g.guardian_person_id) bt
   WHERE bt.person_id = p_person_id AND bt.session_id = g.session_id LIMIT 1;
  IF NOT FOUND THEN
    RETURN 'not_booked';
  END IF;
  IF b.on_site THEN
    RETURN 'already_on_site';
  END IF;

  v_unassigned := NOT EXISTS (
    SELECT 1 FROM assignments a
     WHERE a.org_id = g.org_id AND a.session_id = g.session_id AND a.person_id = p_person_id AND a.active
  );
  BEGIN
    INSERT INTO check_ins (org_id, person_id, checked_in_at, checked_in_by, method, session_id, session_unassigned)
    VALUES (g.org_id, p_person_id, p_at, NULL, 'qr', g.session_id, v_unassigned);
  EXCEPTION WHEN unique_violation THEN
    RETURN 'already_on_site';
  END;

  INSERT INTO audit_log (org_id, actor_id, action, entity, entity_id, data)
  VALUES (g.org_id, NULL, 'attendance.check_in', 'person', p_person_id::text,
          jsonb_build_object('via', 'kiosk', 'sessionId', g.session_id, 'linkId', g.link_id, 'sessionUnassigned', v_unassigned));
  RETURN 'ok';
END $$;

DROP FUNCTION public.buxa_gate_household_for_email_v1(text);
DROP FUNCTION public.buxa_gate_issue_code_v1(uuid, text, bytea, integer, integer);
DROP FUNCTION public.buxa_gate_consume_code_v1(uuid, text, bytea, integer);
DROP FUNCTION public.buxa_gate_issue_device_v1(uuid, uuid, bytea);

-- ----- A phone stops working when its guardian's access changes --------------------------------------------------------------
CREATE FUNCTION public.buxa_revoke_guardian_devices(p_org uuid, p_person uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  UPDATE gate_verification_codes SET used_at = now()
   WHERE org_id = p_org AND guardian_person_id = p_person AND used_at IS NULL;
  WITH gone AS (
    UPDATE device_tokens SET revoked_at = now(), revoked_by = current_user_id()
     WHERE org_id = p_org AND guardian_person_id = p_person AND revoked_at IS NULL
     RETURNING id, household_id
  )
  INSERT INTO audit_log (org_id, actor_id, action, entity, entity_id, data)
  SELECT p_org, current_user_id(), 'gate.device_revoke', 'device', gone.id::text,
         jsonb_build_object('householdId', gone.household_id, 'reason', 'access_changed')
    FROM gone WHERE EXISTS (SELECT 1 FROM orgs o WHERE o.id = p_org);
END $$;
REVOKE ALL ON FUNCTION public.buxa_revoke_guardian_devices(uuid, uuid) FROM PUBLIC;

CREATE FUNCTION public.gate_revoke_on_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF TG_TABLE_NAME = 'household_members' THEN
    IF OLD.is_guardian AND (TG_OP = 'DELETE' OR NOT NEW.is_guardian OR (OLD.can_pickup AND NOT NEW.can_pickup)
                            OR NEW.household_id <> OLD.household_id OR NEW.person_id <> OLD.person_id) THEN
      PERFORM buxa_revoke_guardian_devices(OLD.org_id, OLD.person_id);
    END IF;
  ELSIF TG_TABLE_NAME = 'people' THEN
    IF lower(btrim(NEW.email)) IS DISTINCT FROM lower(btrim(OLD.email))
       OR (OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL) THEN
      PERFORM buxa_revoke_guardian_devices(OLD.org_id, OLD.id);
    END IF;
  ELSIF TG_TABLE_NAME = 'guardian_logins' THEN
    PERFORM buxa_revoke_guardian_devices(OLD.org_id, OLD.person_id);
  ELSIF NEW.token_hash IS DISTINCT FROM OLD.token_hash THEN
    -- A new camp link: every phone confirms again.
    PERFORM buxa_revoke_guardian_devices(d.org_id, d.guardian_person_id)
       FROM (SELECT DISTINCT org_id, guardian_person_id FROM device_tokens
              WHERE org_id = NEW.org_id AND revoked_at IS NULL) d;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.gate_revoke_on_change() FROM PUBLIC;
CREATE TRIGGER gate_revoke_on_change AFTER UPDATE OR DELETE ON public.household_members
  FOR EACH ROW EXECUTE FUNCTION public.gate_revoke_on_change();
CREATE TRIGGER gate_revoke_on_change AFTER UPDATE OF email, archived_at ON public.people
  FOR EACH ROW EXECUTE FUNCTION public.gate_revoke_on_change();
CREATE TRIGGER gate_revoke_on_change AFTER DELETE ON public.guardian_logins
  FOR EACH ROW EXECUTE FUNCTION public.gate_revoke_on_change();
CREATE TRIGGER gate_revoke_on_change AFTER UPDATE OF token_hash ON public.camp_gates
  FOR EACH ROW EXECUTE FUNCTION public.gate_revoke_on_change();
