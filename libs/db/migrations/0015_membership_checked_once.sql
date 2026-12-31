-- Check the caller's membership once per query on the four tables large pages scan, not once per row.
--
-- is_member() is SECURITY DEFINER, so it cannot be inlined, and the old rules called it for every row read. The rows the rule
-- allows are unchanged: it already required org_id = current_org(), so asking about current_org() in a subquery gives the same
-- answer, and Postgres works it out once for the statement (as kiosk_links_staff does).

ALTER POLICY people_tenant ON public.people
  USING (org_id = public.current_org() AND (SELECT public.is_member(public.current_org())) IS NOT NULL)
  WITH CHECK (org_id = public.current_org() AND (SELECT public.is_member(public.current_org())) IS NOT NULL);

ALTER POLICY person_roles_tenant ON public.person_roles
  USING (org_id = public.current_org() AND (SELECT public.is_member(public.current_org())) IS NOT NULL)
  WITH CHECK (org_id = public.current_org() AND (SELECT public.is_member(public.current_org())) IS NOT NULL);

ALTER POLICY memberships_tenant ON public.memberships
  USING (org_id = public.current_org() AND (SELECT public.is_member(public.current_org())) IS NOT NULL)
  WITH CHECK (org_id = public.current_org() AND (SELECT public.is_member(public.current_org())) IS NOT NULL);

ALTER POLICY check_ins_tenant ON public.check_ins
  USING (org_id = public.current_org() AND (SELECT public.is_member(public.current_org())) IS NOT NULL)
  WITH CHECK (org_id = public.current_org() AND (SELECT public.is_member(public.current_org())) IS NOT NULL);
