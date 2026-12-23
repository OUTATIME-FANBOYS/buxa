-- drop-approved: v0.6 (the lookup for the removed web scheduled job; the job below replaces it, and no data is removed)
-- Ask Buxa retention, done by the database.
--
-- 1. A daily function deletes chats started more than 30 days ago, with their messages, and removes the request text of drafts that
--    old which were never confirmed. It is scheduled with pg_cron where that extension can be installed.
-- 2. A person may also remove the request text of their own drafts, which the app does when they open the panel.
-- 3. Request text stored before names and phone numbers were filtered out is removed. Rows in audit_log cannot be changed (the log
--    is append-only), so any such text there stays; only development data existed when this was written.

DROP FUNCTION public.buxa_expired_assistant_chat_owners();

UPDATE public.assistant_drafts SET request_text = '[removed]';

GRANT UPDATE (request_text) ON TABLE public.assistant_drafts TO buxa_app;

-- Runs with the migration login's rights, which bypass row-level security. No web request can call it.
CREATE FUNCTION public.buxa_delete_expired_assistant_data() RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  DELETE FROM assistant_chats WHERE created_at < now() - interval '30 days';
  UPDATE assistant_drafts SET request_text = '[removed]'
   WHERE created_at < now() - interval '30 days' AND status NOT IN ('confirmed', 'changed', 'undone')
     AND request_text <> '[removed]';
$$;
REVOKE ALL ON FUNCTION public.buxa_delete_expired_assistant_data() FROM PUBLIC;

-- A database without pg_cron (local Docker, CI), or a login that may not use it, still migrates. docs/deploy.md says how to check
-- that the job exists and how to add it by hand.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    RAISE NOTICE 'pg_cron is not available: the Ask Buxa retention job is not scheduled';
    RETURN;
  END IF;
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  PERFORM cron.schedule('buxa-assistant-retention', '30 12 * * *', 'SELECT public.buxa_delete_expired_assistant_data()');
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'The Ask Buxa retention job is not scheduled: %', SQLERRM;
END;
$$;
