-- A session discount, and the price a purchase was quoted (issue #459). A discount is a percentage (a whole number from 1 to 99) or an
-- amount in the session's currency (less than the price). It applies, until and including `discount_until` (camp time zone), to
-- purchases made on or before that day. The day cannot be later than the session's start (`starts_on`). Each discount column is
-- checked here, so a bad value is refused even if the app check is bypassed.
--
-- A purchase keeps what was quoted at the time: `price_minor` is the amount charged as quoted (the discounted price when a discount
-- applied), `list_price_minor` is the session's full price then, and `discount_applied` says which. Later changes to the session do
-- not change an old purchase.

ALTER TABLE public.classes ADD COLUMN discount_type text;
ALTER TABLE public.classes ADD COLUMN discount_value integer;
ALTER TABLE public.classes ADD COLUMN discount_until date;

ALTER TABLE public.classes ADD CONSTRAINT classes_discount_type_check
    CHECK (discount_type IS NULL OR discount_type IN ('percentage', 'amount'));
ALTER TABLE public.classes ADD CONSTRAINT classes_discount_shape
    CHECK ((discount_type IS NULL) = (discount_value IS NULL) AND (discount_type IS NULL) = (discount_until IS NULL));
ALTER TABLE public.classes ADD CONSTRAINT classes_discount_needs_price
    CHECK (discount_type IS NULL OR price_minor IS NOT NULL);
ALTER TABLE public.classes ADD CONSTRAINT classes_discount_percentage_range
    CHECK (discount_type IS DISTINCT FROM 'percentage' OR (discount_value BETWEEN 1 AND 99));
ALTER TABLE public.classes ADD CONSTRAINT classes_discount_amount_range
    CHECK (discount_type IS DISTINCT FROM 'amount'
           OR (price_minor IS NOT NULL AND discount_value >= 1 AND discount_value < price_minor));
-- The until date (inclusive) may not be later than the session's start (its first class): registration closes when the session starts.
ALTER TABLE public.classes ADD CONSTRAINT classes_discount_until_before_start
    CHECK (discount_until IS NULL OR starts_on IS NULL OR discount_until <= starts_on);

-- The purchase snapshot. Existing purchases were all at their full price, so their list price is the price they were charged.
ALTER TABLE public.session_purchases ADD COLUMN list_price_minor integer;
ALTER TABLE public.session_purchases ADD COLUMN discount_applied boolean NOT NULL DEFAULT false;

UPDATE public.session_purchases SET list_price_minor = price_minor WHERE price_minor IS NOT NULL;

ALTER TABLE public.session_purchases ADD CONSTRAINT session_purchases_list_price_check
    CHECK (list_price_minor IS NULL OR (list_price_minor >= 0 AND list_price_minor <= 99999999999));
ALTER TABLE public.session_purchases ADD CONSTRAINT session_purchases_list_price_shape
    CHECK ((list_price_minor IS NULL) = (price_minor IS NULL));
ALTER TABLE public.session_purchases ADD CONSTRAINT session_purchases_discount_shape
    CHECK (NOT discount_applied OR (price_minor IS NOT NULL AND price_minor < list_price_minor));
