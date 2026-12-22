-- Ask Buxa: the progress of an applied proposal. `run` holds each step and its state, saved as the work happens, so a reopened
-- panel shows what was really done. `stop_requested` is separate, so asking to stop is not overwritten by a progress save.
-- Both sit on the draft, which only its own person can read or change.

ALTER TABLE public.assistant_drafts ADD COLUMN run jsonb;
ALTER TABLE public.assistant_drafts ADD COLUMN stop_requested boolean DEFAULT false NOT NULL;
GRANT UPDATE (run, stop_requested) ON TABLE public.assistant_drafts TO buxa_app;
