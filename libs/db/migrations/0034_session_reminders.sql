-- Session reminders (phase 6; docs/phases/06-comms-extras.md, decisions 4 and 5). Numbered 0034 after 0033_guardian_update_own_contact.sql (on Phase6).
--
-- A reminder is one message to the families of one session, sent at a set time before the session ("what to bring"). Two tables:
--   session_reminders: the reminder itself (session, staff-written body, send time, status).
--   reminder_sends:    one row per recipient per reminder. The unique key (reminder, recipient, session) is what makes a second run
--                      of the job unable to send the same message again, even if the reminder's status update was lost.
--
-- The app stores the provider's message id and a status on a send. It does not store the message body on a send row, so no message
-- text sent to a family is kept beside a child's record. The body lives only on the reminder, which staff wrote.
--
-- The feature is behind REMINDERS_ENABLED (default off). The tables exist either way; no code path writes to them while it is off.

CREATE TABLE public.session_reminders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    session_id uuid NOT NULL,
    body text NOT NULL,
    send_at timestamp with time zone NOT NULL,
    status text DEFAULT 'scheduled' NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    sent_at timestamp with time zone,
    CONSTRAINT session_reminders_pkey PRIMARY KEY (id),
    CONSTRAINT session_reminders_org_id_id_key UNIQUE (org_id, id),
    CONSTRAINT session_reminders_org_fkey FOREIGN KEY (org_id) REFERENCES public.orgs(id) ON DELETE CASCADE,
    CONSTRAINT session_reminders_session_fkey FOREIGN KEY (org_id, session_id) REFERENCES public.sessions(org_id, id) ON DELETE CASCADE,
    CONSTRAINT session_reminders_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT session_reminders_body_check CHECK ((length(btrim(body)) >= 1) AND (length(body) <= 2000)),
    CONSTRAINT session_reminders_status_check CHECK (status = ANY (ARRAY['scheduled'::text, 'sent'::text, 'cancelled'::text])),
    CONSTRAINT session_reminders_sent_pair CHECK ((status = 'sent'::text) = (sent_at IS NOT NULL))
);

CREATE INDEX session_reminders_session_idx ON public.session_reminders USING btree (org_id, session_id);
CREATE INDEX session_reminders_due_idx ON public.session_reminders USING btree (send_at) WHERE (status = 'scheduled'::text);
CREATE INDEX session_reminders_created_by_fk_idx ON public.session_reminders USING btree (created_by);

CREATE TABLE public.reminder_sends (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    reminder_id uuid NOT NULL,
    session_id uuid NOT NULL,
    recipient_person_id uuid NOT NULL,
    status text DEFAULT 'claimed' NOT NULL,
    provider_message_id text,
    claimed_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    CONSTRAINT reminder_sends_pkey PRIMARY KEY (id),
    CONSTRAINT reminder_sends_once UNIQUE (reminder_id, recipient_person_id, session_id),
    CONSTRAINT reminder_sends_reminder_fkey FOREIGN KEY (org_id, reminder_id) REFERENCES public.session_reminders(org_id, id) ON DELETE CASCADE,
    CONSTRAINT reminder_sends_session_fkey FOREIGN KEY (org_id, session_id) REFERENCES public.sessions(org_id, id) ON DELETE CASCADE,
    CONSTRAINT reminder_sends_recipient_fkey FOREIGN KEY (org_id, recipient_person_id) REFERENCES public.people(org_id, id) ON DELETE CASCADE,
    CONSTRAINT reminder_sends_status_check CHECK (status = ANY (ARRAY['claimed'::text, 'sent'::text, 'failed'::text])),
    CONSTRAINT reminder_sends_provider_id_check CHECK ((provider_message_id IS NULL) OR ((length(provider_message_id) >= 1) AND (length(provider_message_id) <= 200)))
);

CREATE INDEX reminder_sends_reminder_fk_idx ON public.reminder_sends USING btree (org_id, reminder_id);
CREATE INDEX reminder_sends_session_fk_idx ON public.reminder_sends USING btree (org_id, session_id);
CREATE INDEX reminder_sends_recipient_fk_idx ON public.reminder_sends USING btree (org_id, recipient_person_id);

ALTER TABLE ONLY public.session_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE ONLY public.session_reminders FORCE ROW LEVEL SECURITY;
ALTER TABLE ONLY public.reminder_sends ENABLE ROW LEVEL SECURITY;
ALTER TABLE ONLY public.reminder_sends FORCE ROW LEVEL SECURITY;

-- Staff, admins and owners of the camp may read and write reminders and their send records. Guardians and instructors have no policy here.
CREATE POLICY session_reminders_staff ON public.session_reminders TO buxa_app
    USING (org_id = public.current_org() AND public.is_member(org_id) IN ('staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role))
    WITH CHECK (org_id = public.current_org() AND public.is_member(org_id) IN ('staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role));

CREATE POLICY reminder_sends_staff ON public.reminder_sends TO buxa_app
    USING (org_id = public.current_org() AND public.is_member(org_id) IN ('staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role))
    WITH CHECK (org_id = public.current_org() AND public.is_member(org_id) IN ('staff'::public.org_role, 'admin'::public.org_role, 'owner'::public.org_role));

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.session_reminders TO buxa_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.reminder_sends TO buxa_app;
