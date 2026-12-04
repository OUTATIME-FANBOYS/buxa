-- Session prices and one purchase per child per session (issue #459). The price is on the session (a row of `classes`: the camp
-- run, for example "Winter Camp for 5 to 12 year olds"), not on a class. A child pays the session price once, however many classes
-- the session has. Price is per child, so a purchase row is one child and one session.
--
-- `classes` gets the price as minor units plus an ISO 4217 currency, both or neither, with the same ranges as the other money columns.
-- `session_purchases` is the record that a child has bought the session. A partial unique index allows one live purchase per child
-- per session; a withdrawn registration cancels its purchases (cancelled_at), so the child may register again. Row-level security
-- and grants follow the other tenant tables: the camp is the org_id, and the request role gets only what it needs.

ALTER TABLE public.classes ADD COLUMN price_minor integer;
ALTER TABLE public.classes ADD COLUMN price_currency character(3);
ALTER TABLE public.classes ADD CONSTRAINT classes_price_minor_check
    CHECK (price_minor IS NULL OR (price_minor >= 0 AND price_minor <= 99999999999));
ALTER TABLE public.classes ADD CONSTRAINT classes_price_currency_check
    CHECK (price_currency IS NULL OR price_currency ~ '^[A-Z]{3}$');
ALTER TABLE public.classes ADD CONSTRAINT classes_price_shape
    CHECK ((price_minor IS NULL) = (price_currency IS NULL));

CREATE TABLE public.session_purchases (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    session_id uuid NOT NULL,
    person_id uuid NOT NULL,
    registration_id uuid NOT NULL,
    -- The session's price when the child registered (a snapshot). Null when the session had no price then.
    price_minor integer,
    price_currency character(3),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    cancelled_at timestamp with time zone,
    CONSTRAINT session_purchases_pkey PRIMARY KEY (id),
    CONSTRAINT session_purchases_org_id_id_key UNIQUE (org_id, id),
    CONSTRAINT session_purchases_session_fkey FOREIGN KEY (org_id, session_id) REFERENCES public.classes(org_id, id) ON DELETE CASCADE,
    CONSTRAINT session_purchases_person_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE CASCADE,
    CONSTRAINT session_purchases_registration_fkey FOREIGN KEY (registration_id) REFERENCES public.registrations(id) ON DELETE CASCADE,
    CONSTRAINT session_purchases_price_shape CHECK ((price_minor IS NULL) = (price_currency IS NULL)),
    CONSTRAINT session_purchases_price_minor_check CHECK (price_minor IS NULL OR (price_minor >= 0 AND price_minor <= 99999999999)),
    CONSTRAINT session_purchases_price_currency_check CHECK (price_currency IS NULL OR price_currency ~ '^[A-Z]{3}$')
);

ALTER TABLE ONLY public.session_purchases FORCE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX session_purchases_one_per_child ON public.session_purchases USING btree (session_id, person_id)
    WHERE cancelled_at IS NULL;
CREATE INDEX session_purchases_registration_idx ON public.session_purchases USING btree (org_id, registration_id);

ALTER TABLE public.session_purchases ENABLE ROW LEVEL SECURITY;
CREATE POLICY session_purchases_tenant ON public.session_purchases TO buxa_app
    USING (org_id = public.current_org()) WITH CHECK (org_id = public.current_org());

GRANT SELECT, INSERT ON TABLE public.session_purchases TO buxa_app;
GRANT UPDATE (cancelled_at) ON TABLE public.session_purchases TO buxa_app;
