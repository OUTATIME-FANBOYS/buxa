-- Check-in kiosk (tablet): a link per session, and short 4-digit codes that a confirmed phone shows and the tablet redeems.
--
-- A kiosk link has two tokens. The tablet's token opens the kiosk page. The token in the kiosk's QR code is derived from it by the
-- server and only opens the family phone flow, so a parent who scans the QR code cannot open the keypad. Both are stored as keyed hashes.
--
-- Wrong code entries are counted here, under a row lock, so the limits hold however many requests arrive at once:
-- 10 wrong entries in 10 minutes or 30 in 24 hours for one link, and 10 in 10 minutes for one client address.
-- The numbers are in libs/domain/src/gate/rules.ts and docs/security.md, section 2: change them together.

CREATE TABLE public.kiosk_links (
    id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
    session_id uuid NOT NULL,
    kiosk_hash bytea NOT NULL UNIQUE CHECK (octet_length(kiosk_hash) = 32),
    phone_hash bytea NOT NULL UNIQUE CHECK (octet_length(phone_hash) = 32),
    token_ciphertext bytea NOT NULL,
    token_iv bytea NOT NULL CHECK (octet_length(token_iv) = 12),
    token_auth_tag bytea NOT NULL CHECK (octet_length(token_auth_tag) = 16),
    created_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
    revoked_at timestamptz,
    revoked_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
    wrong_window_start timestamptz,
    wrong_count integer NOT NULL DEFAULT 0,
    wrong_day_start timestamptz,
    wrong_day_count integer NOT NULL DEFAULT 0,
    UNIQUE (org_id, id),
    FOREIGN KEY (org_id, session_id) REFERENCES public.sessions(org_id, id) ON DELETE CASCADE
);
-- One live link per session: a new one replaces the old.
CREATE UNIQUE INDEX kiosk_links_live_session_idx ON public.kiosk_links (org_id, session_id) WHERE revoked_at IS NULL;
CREATE INDEX kiosk_links_session_fk_idx ON public.kiosk_links (org_id, session_id);
CREATE INDEX kiosk_links_created_by_fk_idx ON public.kiosk_links (created_by);
CREATE INDEX kiosk_links_revoked_by_fk_idx ON public.kiosk_links (revoked_by);

CREATE FUNCTION public.kiosk_links_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at THEN
    RAISE EXCEPTION 'A revoked kiosk link cannot be reinstated' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.org_id IS DISTINCT FROM OLD.org_id OR NEW.session_id IS DISTINCT FROM OLD.session_id
     OR NEW.kiosk_hash IS DISTINCT FROM OLD.kiosk_hash OR NEW.phone_hash IS DISTINCT FROM OLD.phone_hash THEN
    RAISE EXCEPTION 'A kiosk link identity cannot be changed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER kiosk_links_guard BEFORE UPDATE ON public.kiosk_links FOR EACH ROW EXECUTE FUNCTION public.kiosk_links_guard();

ALTER TABLE public.kiosk_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kiosk_links FORCE ROW LEVEL SECURITY;
CREATE POLICY kiosk_links_staff ON public.kiosk_links TO buxa_app
  USING (org_id = public.current_org()
         AND (SELECT public.is_member(public.current_org())) = ANY (ARRAY['owner'::public.org_role, 'admin'::public.org_role, 'staff'::public.org_role]))
  WITH CHECK (org_id = public.current_org()
         AND (SELECT public.is_member(public.current_org())) = ANY (ARRAY['owner'::public.org_role, 'admin'::public.org_role, 'staff'::public.org_role]));
GRANT SELECT, INSERT, UPDATE ON public.kiosk_links TO buxa_app;

-- A code a phone asked for. Once redeemed it carries a short-lived grant, held only in the kiosk page's memory, for that
-- household's children in that session. The request role has no access: only the functions below touch it.
CREATE TABLE public.kiosk_codes (
    id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
    link_id uuid NOT NULL,
    household_id uuid NOT NULL,
    device_id uuid NOT NULL,
    code_hash bytea NOT NULL CHECK (octet_length(code_hash) = 32),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    used_at timestamptz,
    grant_hash bytea UNIQUE CHECK (octet_length(grant_hash) = 32),
    grant_expires_at timestamptz,
    closed_at timestamptz,
    FOREIGN KEY (org_id, link_id) REFERENCES public.kiosk_links(org_id, id) ON DELETE CASCADE,
    FOREIGN KEY (org_id, household_id) REFERENCES public.households(org_id, id) ON DELETE CASCADE,
    FOREIGN KEY (org_id, device_id) REFERENCES public.device_tokens(org_id, id) ON DELETE CASCADE
);
-- Unique among the codes of a link that are not used up.
CREATE UNIQUE INDEX kiosk_codes_live_code_idx ON public.kiosk_codes (link_id, code_hash) WHERE used_at IS NULL;
CREATE INDEX kiosk_codes_link_fk_idx ON public.kiosk_codes (org_id, link_id);
CREATE INDEX kiosk_codes_household_fk_idx ON public.kiosk_codes (org_id, household_id);
CREATE INDEX kiosk_codes_device_fk_idx ON public.kiosk_codes (org_id, device_id);

ALTER TABLE public.kiosk_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kiosk_codes FORCE ROW LEVEL SECURITY;
CREATE POLICY kiosk_codes_deny ON public.kiosk_codes TO buxa_app USING (false) WITH CHECK (false);

-- Internal. A link works while it is not revoked, its camp is not archived, and its session is live and has not ended in camp time.
-- The last day is the session's end date, or, with none, its last active class date; with neither, the session has not ended.
CREATE FUNCTION public.buxa_kiosk_link_live(p_link uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1 FROM kiosk_links k
      JOIN orgs o ON o.id = k.org_id AND o.archived_at IS NULL
      JOIN sessions s ON s.org_id = k.org_id AND s.id = k.session_id AND s.status = 'live' AND s.archived_at IS NULL
     WHERE k.id = p_link AND k.revoked_at IS NULL
       AND (now() AT TIME ZONE o.timezone)::date <= COALESCE(
             s.ends_on,
             (SELECT max((m.ends_at AT TIME ZONE o.timezone)::date) FROM class_meetings m
               WHERE m.org_id = s.org_id AND m.session_id = s.id AND m.status = 'active'),
             (now() AT TIME ZONE o.timezone)::date))
$$;
REVOKE ALL ON FUNCTION public.buxa_kiosk_link_live(uuid) FROM PUBLIC;

-- A live link by one of its two tokens: 'kiosk' (the tablet) or 'phone' (the QR code).
CREATE FUNCTION public.buxa_kiosk_link_v1(p_hash bytea, p_surface text)
    RETURNS TABLE(link_id uuid, org_id uuid, camp_name text, camp_timezone text, session_id uuid, session_name text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT k.id, o.id, o.name, o.timezone, s.id, s.name
    FROM kiosk_links k
    JOIN orgs o ON o.id = k.org_id
    JOIN sessions s ON s.org_id = k.org_id AND s.id = k.session_id
   WHERE CASE p_surface WHEN 'kiosk' THEN k.kiosk_hash = p_hash WHEN 'phone' THEN k.phone_hash = p_hash ELSE false END
     AND buxa_kiosk_link_live(k.id)
$$;
REVOKE ALL ON FUNCTION public.buxa_kiosk_link_v1(bytea, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_kiosk_link_v1(bytea, text) TO buxa_app;

-- A confirmed phone asks for a code: only with a live device of the link's camp, and a child of that household booked today in
-- the link's session. A new code voids the household's earlier one. 'collision' asks the caller to try another code.
CREATE FUNCTION public.buxa_kiosk_issue_code_v1(p_phone_hash bytea, p_device_hash bytea, p_code_hash bytea, p_ttl_seconds integer)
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
  SELECT t.id, t.household_id INTO d FROM device_tokens t
   WHERE t.token_hash = p_device_hash AND t.org_id = k.org_id AND t.revoked_at IS NULL AND t.expires_at > now();
  IF NOT FOUND THEN
    RETURN 'refused';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM buxa_booked_today(k.org_id, d.household_id) b WHERE b.session_id = k.session_id) THEN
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
REVOKE ALL ON FUNCTION public.buxa_kiosk_issue_code_v1(bytea, bytea, bytea, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_kiosk_issue_code_v1(bytea, bytea, bytea, integer) TO buxa_app;

-- The tablet enters a code. 'ok' starts a two-minute grant; 'wrong' is counted; 'locked' looks at no code at all;
-- 'refused' is a link that does not work. p_address_key is the hashed rate-limit key of the client address.
CREATE FUNCTION public.buxa_kiosk_redeem_v1(p_kiosk_hash bytea, p_code_hash bytea, p_grant_hash bytea, p_address_key text)
    RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  k kiosk_links%ROWTYPE;
  c RECORD;
  v_window integer;
  v_day integer;
BEGIN
  SELECT * INTO k FROM kiosk_links x WHERE x.kiosk_hash = p_kiosk_hash FOR UPDATE;
  IF NOT FOUND OR NOT buxa_kiosk_link_live(k.id) THEN
    RETURN 'refused';
  END IF;

  v_window := CASE WHEN k.wrong_window_start > now() - interval '10 minutes' THEN k.wrong_count ELSE 0 END;
  v_day := CASE WHEN k.wrong_day_start > now() - interval '1 day' THEN k.wrong_day_count ELSE 0 END;
  IF v_window >= 10 OR v_day >= 30 OR EXISTS (
       SELECT 1 FROM rate_limits r
        WHERE r.key = p_address_key AND r.window_start > now() - interval '10 minutes' AND r.count >= 10) THEN
    RETURN 'locked';
  END IF;

  SELECT x.id, x.household_id INTO c
    FROM kiosk_codes x
    JOIN device_tokens t ON t.org_id = x.org_id AND t.id = x.device_id AND t.revoked_at IS NULL AND t.expires_at > now()
   WHERE x.link_id = k.id AND x.code_hash = p_code_hash AND x.used_at IS NULL AND x.expires_at > now()
     FOR UPDATE OF x;

  IF FOUND THEN
    UPDATE kiosk_codes SET used_at = now(), grant_hash = p_grant_hash, grant_expires_at = now() + interval '2 minutes'
     WHERE id = c.id;
    INSERT INTO audit_log (org_id, actor_id, action, entity, entity_id, data)
    VALUES (k.org_id, NULL, 'kiosk.code_redeem', 'household', c.household_id::text,
            jsonb_build_object('linkId', k.id, 'sessionId', k.session_id, 'outcome', 'ok'));
    RETURN 'ok';
  END IF;

  UPDATE kiosk_links SET
    wrong_window_start = CASE WHEN wrong_window_start > now() - interval '10 minutes' THEN wrong_window_start ELSE now() END,
    wrong_count = v_window + 1,
    wrong_day_start = CASE WHEN wrong_day_start > now() - interval '1 day' THEN wrong_day_start ELSE now() END,
    wrong_day_count = v_day + 1
   WHERE id = k.id;
  PERFORM rate_limit_hit(p_address_key, 10, 600);
  INSERT INTO audit_log (org_id, actor_id, action, entity, entity_id, data)
  VALUES (k.org_id, NULL, 'kiosk.code_redeem', 'kiosk_link', k.id::text,
          jsonb_build_object('sessionId', k.session_id, 'outcome', 'wrong', 'wrongInWindow', v_window + 1, 'wrongToday', v_day + 1));
  RETURN 'wrong';
END $$;
REVOKE ALL ON FUNCTION public.buxa_kiosk_redeem_v1(bytea, bytea, bytea, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_kiosk_redeem_v1(bytea, bytea, bytea, text) TO buxa_app;

-- Internal. The redeemed code a kiosk page still holds: the grant is live, not closed, for this link, and the phone is not revoked.
CREATE FUNCTION public.buxa_kiosk_grant(p_kiosk_hash bytea, p_grant_hash bytea)
    RETURNS TABLE(code_id uuid, org_id uuid, link_id uuid, session_id uuid, household_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT c.id, k.org_id, k.id, k.session_id, c.household_id
    FROM kiosk_codes c
    JOIN kiosk_links k ON k.org_id = c.org_id AND k.id = c.link_id
    JOIN device_tokens t ON t.org_id = c.org_id AND t.id = c.device_id AND t.revoked_at IS NULL AND t.expires_at > now()
   WHERE c.grant_hash = p_grant_hash AND k.kiosk_hash = p_kiosk_hash
     AND c.grant_expires_at > now() AND c.closed_at IS NULL AND buxa_kiosk_link_live(k.id)
$$;
REVOKE ALL ON FUNCTION public.buxa_kiosk_grant(bytea, bytea) FROM PUBLIC;

-- The household's children booked today in the link's session: first name and family initial only.
CREATE FUNCTION public.buxa_kiosk_children_v1(p_kiosk_hash bytea, p_grant_hash bytea)
    RETURNS TABLE(person_id uuid, given_name text, family_initial text, on_site boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT b.person_id, b.given_name, left(btrim(b.family_name), 1), b.on_site
    FROM buxa_kiosk_grant(p_kiosk_hash, p_grant_hash) g
    CROSS JOIN LATERAL buxa_booked_today(g.org_id, g.household_id) b
   WHERE b.session_id = g.session_id
   ORDER BY b.given_name, b.person_id
$$;
REVOKE ALL ON FUNCTION public.buxa_kiosk_children_v1(bytea, bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_kiosk_children_v1(bytea, bytea) TO buxa_app;

CREATE FUNCTION public.buxa_kiosk_check_in_v1(p_kiosk_hash bytea, p_grant_hash bytea, p_person_id uuid, p_at timestamp with time zone)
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
  SELECT bt.on_site INTO b FROM buxa_booked_today(g.org_id, g.household_id) bt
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
REVOKE ALL ON FUNCTION public.buxa_kiosk_check_in_v1(bytea, bytea, uuid, timestamp with time zone) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_kiosk_check_in_v1(bytea, bytea, uuid, timestamp with time zone) TO buxa_app;

-- Done, or idle: the grant ends now.
CREATE FUNCTION public.buxa_kiosk_close_v1(p_kiosk_hash bytea, p_grant_hash bytea) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  UPDATE kiosk_codes SET closed_at = now()
   WHERE id IN (SELECT g.code_id FROM buxa_kiosk_grant(p_kiosk_hash, p_grant_hash) g)
$$;
REVOKE ALL ON FUNCTION public.buxa_kiosk_close_v1(bytea, bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_kiosk_close_v1(bytea, bytea) TO buxa_app;
