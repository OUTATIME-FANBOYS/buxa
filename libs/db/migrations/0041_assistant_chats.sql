-- drop-approved: v0.6 (the draft status check is replaced with a wider one; nothing is removed)
-- Ask Buxa saved chats. A chat belongs to one person in one camp, and row-level security lets no one else read it, the owner included.
-- A chat is deleted 30 days after it was started. The app hides it from that moment; the daily scheduled job (/api/cron/delete-old-chats)
-- removes the rows. An answer stores its text and which lists were read, never the rows read; a draft stores only its id.

CREATE TABLE public.assistant_chats (
    id uuid NOT NULL,
    org_id uuid NOT NULL,
    user_id uuid NOT NULL,
    title text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT assistant_chats_pkey PRIMARY KEY (id),
    CONSTRAINT assistant_chats_owner_key UNIQUE (org_id, user_id, id),
    CONSTRAINT assistant_chats_org_fkey FOREIGN KEY (org_id) REFERENCES public.orgs(id) ON DELETE CASCADE,
    CONSTRAINT assistant_chats_user_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE,
    CONSTRAINT assistant_chats_title_check CHECK (length(title) BETWEEN 1 AND 80)
);

CREATE TABLE public.assistant_messages (
    id bigint GENERATED ALWAYS AS IDENTITY,
    org_id uuid NOT NULL,
    user_id uuid NOT NULL,
    chat_id uuid NOT NULL,
    content jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT assistant_messages_pkey PRIMARY KEY (id),
    CONSTRAINT assistant_messages_chat_fkey FOREIGN KEY (org_id, user_id, chat_id)
        REFERENCES public.assistant_chats(org_id, user_id, id) ON DELETE CASCADE,
    CONSTRAINT assistant_messages_size_check CHECK (octet_length(content::text) <= 60000)
);

ALTER TABLE ONLY public.assistant_chats ENABLE ROW LEVEL SECURITY;
ALTER TABLE ONLY public.assistant_chats FORCE ROW LEVEL SECURITY;
ALTER TABLE ONLY public.assistant_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE ONLY public.assistant_messages FORCE ROW LEVEL SECURITY;

CREATE POLICY assistant_chats_own ON public.assistant_chats TO buxa_app
    USING (org_id = public.current_org() AND user_id = public.current_user_id())
    WITH CHECK (org_id = public.current_org() AND user_id = public.current_user_id());
CREATE POLICY assistant_messages_own ON public.assistant_messages TO buxa_app
    USING (org_id = public.current_org() AND user_id = public.current_user_id())
    WITH CHECK (org_id = public.current_org() AND user_id = public.current_user_id());

GRANT SELECT, INSERT, DELETE ON TABLE public.assistant_chats TO buxa_app;
GRANT SELECT, INSERT ON TABLE public.assistant_messages TO buxa_app;

CREATE INDEX assistant_chats_created_idx ON public.assistant_chats USING btree (created_at);
CREATE INDEX assistant_chats_user_fk_idx ON public.assistant_chats USING btree (user_id);
CREATE INDEX assistant_messages_chat_idx ON public.assistant_messages USING btree (org_id, user_id, chat_id, id);

-- The scheduled job's list of whose chats are past 30 days. Ids only, no arguments; each person's rows are then deleted under
-- their own row-level security, so nothing can delete or read another person's chat.
CREATE FUNCTION public.buxa_expired_assistant_chat_owners() RETURNS TABLE(org_id uuid, user_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT DISTINCT c.org_id, c.user_id FROM assistant_chats c WHERE c.created_at < now() - interval '30 days'
$$;
REVOKE ALL ON FUNCTION public.buxa_expired_assistant_chat_owners() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_expired_assistant_chat_owners() TO buxa_app;

-- A draft replaced by a follow-up in the same chat.
ALTER TABLE public.assistant_drafts DROP CONSTRAINT assistant_drafts_status_check;
ALTER TABLE public.assistant_drafts ADD CONSTRAINT assistant_drafts_status_check
    CHECK (status IN ('pending', 'confirmed', 'changed', 'refused', 'expired', 'discarded', 'undone', 'superseded'));
