-- Ask Buxa: what it may do in each area. Only switches that differ from the default are stored: reading and creating are on,
-- changing existing records is off. Who may update the camp row is unchanged.

ALTER TABLE public.orgs ADD COLUMN assistant_switches jsonb DEFAULT '{}'::jsonb NOT NULL;
GRANT UPDATE (assistant_switches) ON TABLE public.orgs TO buxa_app;
