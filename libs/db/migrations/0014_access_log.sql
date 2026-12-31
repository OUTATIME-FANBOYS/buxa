-- Who viewed, downloaded or exported children's records: ids only. The app writes through buxa_log_access_v1, which takes the
-- actor and the time from the database. Entries cannot be changed or removed, and only the camp's owner reads them. No foreign
-- key: an entry outlives the person, file or camp it names.
CREATE TABLE public.access_log (
    org_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    actor_id uuid NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    action text NOT NULL CHECK (action IN ('view', 'download', 'export')),
    subject text NOT NULL CHECK (subject ~ '^[a-z_]{1,60}$'),
    subject_ids uuid[] NOT NULL DEFAULT '{}',
    PRIMARY KEY (org_id, id)
);
CREATE INDEX access_log_org_at_idx ON public.access_log (org_id, at);

ALTER TABLE public.access_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_log FORCE ROW LEVEL SECURITY;
CREATE POLICY access_log_owner_read ON public.access_log FOR SELECT TO buxa_app
  USING (org_id = public.current_org() AND (SELECT public.is_member(public.current_org())) = 'owner'::public.org_role);
REVOKE ALL ON public.access_log FROM PUBLIC;
GRANT SELECT ON public.access_log TO buxa_app;

CREATE FUNCTION public.access_log_append_only() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION 'The access log is append-only' USING ERRCODE = '42501';
END $$;
CREATE TRIGGER access_log_append_only BEFORE UPDATE OR DELETE ON public.access_log
  FOR EACH ROW EXECUTE FUNCTION public.access_log_append_only();
CREATE TRIGGER access_log_no_truncate BEFORE TRUNCATE ON public.access_log
  FOR EACH STATEMENT EXECUTE FUNCTION public.access_log_append_only();

CREATE FUNCTION public.buxa_log_access_v1(p_org_id uuid, p_action text, p_subject text, p_ids uuid[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  IF p_org_id IS DISTINCT FROM current_org() OR current_user_id() IS NULL OR is_member(p_org_id) IS NULL THEN
    RAISE EXCEPTION 'Not a member of this camp' USING ERRCODE = '42501';
  END IF;
  INSERT INTO access_log (org_id, actor_id, action, subject, subject_ids)
  VALUES (p_org_id, current_user_id(), p_action, p_subject, COALESCE(p_ids, '{}'));
END $$;
REVOKE ALL ON FUNCTION public.buxa_log_access_v1(uuid, text, text, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_log_access_v1(uuid, text, text, uuid[]) TO buxa_app;
