-- drop-approved: v0.6 (the status check is replaced with a wider one; nothing is removed)
-- Ask Buxa: who may use the assistant, and two more outcomes for a draft (discarded, undone).
-- The camp switch (orgs.assistant_enabled, owner only) still turns the whole assistant off. These two only narrow it, and follow the
-- ordinary update policy on orgs (admins and the owner).

ALTER TABLE public.orgs ADD COLUMN assistant_admins boolean DEFAULT true NOT NULL;
ALTER TABLE public.orgs ADD COLUMN assistant_teachers boolean DEFAULT true NOT NULL;
GRANT UPDATE (assistant_admins, assistant_teachers) ON TABLE public.orgs TO buxa_app;

ALTER TABLE public.assistant_drafts DROP CONSTRAINT assistant_drafts_status_check;
ALTER TABLE public.assistant_drafts ADD CONSTRAINT assistant_drafts_status_check
    CHECK (status IN ('pending', 'confirmed', 'changed', 'refused', 'expired', 'discarded', 'undone'));
