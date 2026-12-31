-- The same change as 0015, on the other rules whose tables pages read in bulk: ask for the caller's membership once per
-- statement, not once per row. Each rule already requires org_id = current_org(), so the rows it allows are unchanged.
-- The rules on smaller tables are left as they are.

ALTER POLICY class_meetings_tenant ON public.class_meetings
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL))
  WITH CHECK ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL));

ALTER POLICY classes_tenant ON public.classes
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL))
  WITH CHECK ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL));

ALTER POLICY enrolments_tenant ON public.enrolments
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL))
  WITH CHECK ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL));

ALTER POLICY household_members_tenant ON public.household_members
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL))
  WITH CHECK ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL));

ALTER POLICY households_tenant ON public.households
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL))
  WITH CHECK ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL));

ALTER POLICY meeting_participants_tenant ON public.meeting_participants
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL) AND ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL))
  WITH CHECK ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL) AND ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL));

ALTER POLICY members_read ON public.org_members
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL));

ALTER POLICY registration_form_sessions_tenant ON public.registration_form_sessions
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL) AND ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL))
  WITH CHECK ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL) AND ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL));

ALTER POLICY registration_form_versions_tenant ON public.registration_form_versions
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL) AND ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL))
  WITH CHECK ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL) AND ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL));

ALTER POLICY registration_forms_tenant ON public.registration_forms
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL) AND ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL))
  WITH CHECK ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL) AND ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL));

ALTER POLICY registrations_tenant ON public.registrations
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL) AND ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL))
  WITH CHECK ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL) AND ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL));

ALTER POLICY seat_holds_tenant ON public.seat_holds
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL) AND ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL))
  WITH CHECK ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL) AND ((SELECT public.buxa_volunteer_kind(public.current_org())) IS NULL));

ALTER POLICY session_instructors_tenant ON public.session_instructors
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL))
  WITH CHECK ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL));

ALTER POLICY sessions_tenant ON public.sessions
  USING ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL))
  WITH CHECK ((org_id = public.current_org()) AND ((SELECT public.is_member(public.current_org())) IS NOT NULL));
