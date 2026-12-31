-- Five tables checked only which camp was asked for, not who was asking, so a parent's login, an expired team member or an
-- outsider who set the camp could read them in the database. They now need a current membership, as the other camp tables do.
-- Parents keep reading their own child's registration rows through registration_classes_guardian_read.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['assignments', 'groups', 'rooms', 'registration_classes', 'session_purchases'] LOOP
    EXECUTE format(
      'ALTER POLICY %I ON %I USING (org_id = current_org() AND (SELECT is_member(current_org())) IS NOT NULL)
         WITH CHECK (org_id = current_org() AND (SELECT is_member(current_org())) IS NOT NULL)',
      t || '_tenant', t);
  END LOOP;
END $$;
