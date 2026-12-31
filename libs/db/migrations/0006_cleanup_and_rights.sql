-- Two owner-approved changes: delete old one-time codes and seat holds, and take away two delete rights nothing uses.
-- Nothing else is removed: the audit log, project activity and agent proposals are kept.

-- ===== Cleanup of codes and seat holds =====

-- "Old" is 30 days after a code expired, or after a hold was released (or, never released, expired). A hold that a
-- registration points to is that registration's record of the place (deleting it would cascade to registration_classes), so
-- it is kept.
CREATE FUNCTION public.buxa_delete_expired_codes_and_holds() RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  DELETE FROM gate_verification_codes WHERE expires_at < now() - interval '30 days';
  DELETE FROM kiosk_codes WHERE expires_at < now() - interval '30 days';
  DELETE FROM seat_holds h
   WHERE coalesce(h.released_at, h.expires_at) < now() - interval '30 days'
     AND NOT EXISTS (SELECT 1 FROM registration_classes rc WHERE rc.org_id = h.org_id AND rc.hold_id = h.id);
$$;

-- Only the scheduled job runs it, as the migration login. No app login may.
REVOKE ALL ON FUNCTION public.buxa_delete_expired_codes_and_holds() FROM PUBLIC;

-- The daily job, where pg_cron can be installed (as for the Ask Buxa retention job in the baseline).
-- A database without pg_cron (local Docker, CI), or a login that may not use it, still migrates. docs/deploy.md says how to
-- check that the job exists and how to add it by hand.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    RAISE NOTICE 'pg_cron is not available: the expired codes and holds job is not scheduled';
    RETURN;
  END IF;
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  PERFORM cron.schedule('buxa-expired-cleanup', '45 12 * * *', 'SELECT public.buxa_delete_expired_codes_and_holds()');
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'The expired codes and holds job is not scheduled: %', SQLERRM;
END
$$;

-- ===== Delete rights =====

-- The app never deletes a reminder (cancelling one is an update) or a send record, which is what stops a second send. Rows
-- still go with their session, person or camp: a foreign key cascade runs with the table owner's rights, not the app's.
REVOKE DELETE ON TABLE public.session_reminders, public.reminder_sends FROM buxa_app;
