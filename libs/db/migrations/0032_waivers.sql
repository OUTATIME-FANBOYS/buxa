-- Waivers: versioned, signed, immutable (docs/phases/06-comms-extras.md, "Words we use" and Decisions 3; acceptance: a signature stores
-- the version, the time and the signer and cannot be altered afterwards).
--
-- A waiver version is one published text of a camp's waiver. Staff never edit a version: a change is a new row with the next number.
-- A signature records the version it was given on, so a new version never changes an earlier signature. Both tables refuse UPDATE,
-- DELETE and TRUNCATE in the database (a trigger), so no role, including the owner's request role, can alter a signed record.
-- Parents sign only through buxa_sign_waiver_v1, which signs the current version for a camper the signed-in guardian guards.
-- This migration adds the service layer only. The parent portal screens are not built here (phase 6, later item).

CREATE TABLE public.waiver_versions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    version integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    immutable boolean DEFAULT true NOT NULL,
    CONSTRAINT waiver_versions_pkey PRIMARY KEY (id),
    CONSTRAINT waiver_versions_org_id_key UNIQUE (org_id, id),
    CONSTRAINT waiver_versions_org_version_key UNIQUE (org_id, version),
    CONSTRAINT waiver_versions_org_fkey FOREIGN KEY (org_id) REFERENCES public.orgs(id),
    CONSTRAINT waiver_versions_version_check CHECK (version >= 1),
    CONSTRAINT waiver_versions_title_check CHECK (char_length(btrim(title)) > 0),
    CONSTRAINT waiver_versions_body_check CHECK (char_length(btrim(body)) > 0),
    CONSTRAINT waiver_versions_immutable_check CHECK (immutable)
);

CREATE TABLE public.waiver_signatures (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    waiver_version_id uuid NOT NULL,
    camper_person_id uuid NOT NULL,
    signer_person_id uuid NOT NULL,
    signer_user_id uuid NOT NULL,
    signer_name text NOT NULL,
    signed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT waiver_signatures_pkey PRIMARY KEY (id),
    CONSTRAINT waiver_signatures_version_fkey FOREIGN KEY (org_id, waiver_version_id) REFERENCES public.waiver_versions(org_id, id),
    CONSTRAINT waiver_signatures_camper_fkey FOREIGN KEY (org_id, camper_person_id) REFERENCES public.people(org_id, id),
    CONSTRAINT waiver_signatures_signer_fkey FOREIGN KEY (org_id, signer_person_id) REFERENCES public.people(org_id, id),
    CONSTRAINT waiver_signatures_user_fkey FOREIGN KEY (signer_user_id) REFERENCES public.users(id),
    CONSTRAINT waiver_signatures_org_fkey FOREIGN KEY (org_id) REFERENCES public.orgs(id),
    CONSTRAINT waiver_signatures_name_check CHECK (char_length(btrim(signer_name)) > 0)
);

CREATE INDEX waiver_signatures_version_idx ON public.waiver_signatures USING btree (org_id, waiver_version_id);
CREATE INDEX waiver_signatures_camper_idx ON public.waiver_signatures USING btree (org_id, camper_person_id);
CREATE INDEX waiver_signatures_signer_person_idx ON public.waiver_signatures USING btree (org_id, signer_person_id);
CREATE INDEX waiver_signatures_signer_user_idx ON public.waiver_signatures USING btree (signer_user_id);

-- Immutability, in the database. Any UPDATE, DELETE or TRUNCATE on either table is refused, whoever runs it.
CREATE FUNCTION public.waivers_refuse_change() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  RAISE EXCEPTION 'Waivers are immutable: % cannot be % (publish a new waiver version instead)', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

REVOKE ALL ON FUNCTION public.waivers_refuse_change() FROM PUBLIC;

CREATE TRIGGER waiver_versions_refuse_change BEFORE UPDATE OR DELETE ON public.waiver_versions
    FOR EACH ROW EXECUTE FUNCTION public.waivers_refuse_change();
CREATE TRIGGER waiver_versions_refuse_truncate BEFORE TRUNCATE ON public.waiver_versions
    FOR EACH STATEMENT EXECUTE FUNCTION public.waivers_refuse_change();
CREATE TRIGGER waiver_signatures_refuse_change BEFORE UPDATE OR DELETE ON public.waiver_signatures
    FOR EACH ROW EXECUTE FUNCTION public.waivers_refuse_change();
CREATE TRIGGER waiver_signatures_refuse_truncate BEFORE TRUNCATE ON public.waiver_signatures
    FOR EACH STATEMENT EXECUTE FUNCTION public.waivers_refuse_change();

ALTER TABLE ONLY public.waiver_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ONLY public.waiver_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE ONLY public.waiver_signatures ENABLE ROW LEVEL SECURITY;
ALTER TABLE ONLY public.waiver_signatures FORCE ROW LEVEL SECURITY;

-- Staff (any role in the camp) read the versions. A guardian reads the versions of a camp they guard in, to sign them.
CREATE POLICY waiver_versions_member_read ON public.waiver_versions FOR SELECT TO buxa_app
    USING (org_id = public.current_org() AND public.is_member(org_id) IS NOT NULL);

CREATE POLICY waiver_versions_guardian_read ON public.waiver_versions FOR SELECT TO buxa_app
    USING (
      org_id = public.current_org()
      AND EXISTS (
        SELECT 1 FROM public.guardian_logins gl
         WHERE gl.org_id = waiver_versions.org_id AND gl.user_id = public.current_user_id()
           AND public.current_user_id() IS NOT NULL
      )
    );

-- Only an admin or owner publishes a version. There is no UPDATE or DELETE policy, and the trigger refuses both anyway.
CREATE POLICY waiver_versions_admin_insert ON public.waiver_versions FOR INSERT TO buxa_app
    WITH CHECK (org_id = public.current_org() AND public.is_member(org_id) IN ('admin'::public.org_role, 'owner'::public.org_role));

-- Staff read every signature in the camp. A guardian reads the signatures of a child they guard.
CREATE POLICY waiver_signatures_staff_read ON public.waiver_signatures FOR SELECT TO buxa_app
    USING (org_id = public.current_org() AND public.is_member(org_id) IN ('staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role));

CREATE POLICY waiver_signatures_guardian_read ON public.waiver_signatures FOR SELECT TO buxa_app
    USING (org_id = public.current_org() AND public.guardian_can_see_person(camper_person_id));

GRANT SELECT, INSERT ON TABLE public.waiver_versions TO buxa_app;
GRANT SELECT ON TABLE public.waiver_signatures TO buxa_app;

-- Signing. The caller must be a guardian in this camp (a login linked by guardian_logins). The camper must be a child the caller
-- guards, or the caller's own person (an adult signing for themselves). The current version is the highest number in the camp.
-- The signer's name is copied in, so a later rename does not change what was signed. Inserts are made here, not by the request role.
CREATE FUNCTION public.buxa_sign_waiver_v1(p_camper uuid)
    RETURNS TABLE(signature_id uuid, waiver_version_id uuid, waiver_version integer, camper_person_id uuid, signer_person_id uuid, signer_name text, signed_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  v_user uuid := public.current_user_id();
  v_org uuid := public.current_org();
  v_guardian public.guardian_logins%ROWTYPE;
  v_version public.waiver_versions%ROWTYPE;
  v_name text;
  v_signature public.waiver_signatures%ROWTYPE;
BEGIN
  IF v_user IS NULL OR v_org IS NULL THEN
    RAISE EXCEPTION 'Sign in to sign a waiver' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_guardian FROM public.guardian_logins gl WHERE gl.org_id = v_org AND gl.user_id = v_user;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only a guardian or adult linked to this camp can sign a waiver' USING ERRCODE = '42501';
  END IF;

  IF p_camper IS DISTINCT FROM v_guardian.person_id AND NOT public.guardian_can_see_person(p_camper) THEN
    RAISE EXCEPTION 'You can only sign a waiver for a camper you guard' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_version FROM public.waiver_versions wv
   WHERE wv.org_id = v_org
   ORDER BY wv.version DESC
   LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No waiver has been published for this camp' USING ERRCODE = '02000';
  END IF;

  SELECT trim(p.given_name || ' ' || p.family_name) INTO v_name
    FROM public.people p
   WHERE p.org_id = v_org AND p.id = v_guardian.person_id;

  INSERT INTO public.waiver_signatures (org_id, waiver_version_id, camper_person_id, signer_person_id, signer_user_id, signer_name)
  VALUES (v_org, v_version.id, p_camper, v_guardian.person_id, v_user, v_name)
  RETURNING * INTO v_signature;

  RETURN QUERY SELECT v_signature.id, v_version.id, v_version.version, v_signature.camper_person_id, v_signature.signer_person_id, v_signature.signer_name, v_signature.signed_at;
END;
$$;

REVOKE ALL ON FUNCTION public.buxa_sign_waiver_v1(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_sign_waiver_v1(uuid) TO buxa_app;
