-- Camp names, first step: read-only aliases beside the old names.
--
-- The app says camp; the schema says org. Renaming the tables and columns in place breaks any build still running the old names, and
-- the shared database is used by every running build. So this step adds the new names as views and a function over the existing
-- tables, and changes nothing the running app reads or writes:
--   * camps          -> orgs           (the camp row)
--   * camp_members   -> org_members    (who belongs to a camp, and their role)
--   * current_camp() -> current_org()  (the camp of the signed-in request)
-- The views run as the caller (security_invoker), so row-level security on the base tables still decides what each caller sees.
-- The app switches to the new names in a later release; the physical rename and the old names' removal come after that, once no
-- running build uses the old names (expand, then contract).

CREATE VIEW public.camps WITH (security_invoker = true) AS
    SELECT * FROM public.orgs;

CREATE VIEW public.camp_members WITH (security_invoker = true) AS
    SELECT * FROM public.org_members;

CREATE FUNCTION public.current_camp() RETURNS uuid
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT public.current_org();
$$;

GRANT SELECT ON TABLE public.camps TO buxa_app;
GRANT SELECT ON TABLE public.camp_members TO buxa_app;
