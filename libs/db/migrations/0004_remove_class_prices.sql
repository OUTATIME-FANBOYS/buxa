-- drop-approved: v0.4
-- Class prices are removed. A class has no price: prices belong to the session (the camp run), and the session price comes later,
-- in the registration flow (issue #459). This migration drops the price and early-bird columns from `class_series` and `sessions`
-- (a class is a row of `sessions`), and the price snapshot columns on `registration_classes`, with their checks. The stored prices
-- are discarded, not copied. The public session function `buxa_public_classes_v2` keeps its name and grants and is rebuilt without
-- the price columns. Every statement uses IF EXISTS, so the migration runs on any database.

-- The legacy-insert trigger writes a series row for a session insert. It no longer copies a price, so it must not read the columns.
CREATE OR REPLACE FUNCTION public.sessions_make_series_for_legacy_insert() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  tz text;
  new_series_id uuid;
BEGIN
  IF NEW.series_id IS NOT NULL THEN RETURN NEW; END IF;
  SELECT o.timezone INTO tz FROM orgs o WHERE o.id = NEW.org_id;
  INSERT INTO class_series (
    org_id, class_id, name, age_min, age_max, capacity, location, weekdays,
    series_starts_at, series_ends_at
  )
  VALUES (
    NEW.org_id, NEW.class_id,
    COALESCE(NEW.name, (SELECT p.name FROM classes p WHERE p.id = NEW.class_id), 'Untitled session'),
    NEW.age_min, NEW.age_max, NEW.capacity, NEW.location,
    ARRAY[extract(isodow FROM NEW.starts_at AT TIME ZONE tz)::smallint],
    NEW.starts_at, NEW.ends_at
  )
  RETURNING id INTO new_series_id;
  NEW.series_id := new_series_id;
  RETURN NEW;
END $$;

-- The public session function returned the price columns. Its return type changes, so it is dropped and created again with the
-- same name, arguments, security and grants, and without the price columns.
DROP FUNCTION IF EXISTS public.buxa_public_classes_v2(text, uuid, timestamp with time zone);
CREATE FUNCTION public.buxa_public_classes_v2(p_slug text, p_session_id uuid, p_from timestamp with time zone)
    RETURNS TABLE(class_name text, age_min integer, age_max integer, location text, starts_at timestamp with time zone, ends_at timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT s.name, s.age_min, s.age_max, s.location, s.starts_at, s.ends_at
    FROM sessions s
    JOIN classes p ON p.id = s.class_id AND p.org_id = s.org_id
    JOIN orgs o ON o.id = p.org_id
   WHERE o.slug = p_slug AND o.archived_at IS NULL AND p.id = p_session_id AND p.is_public
     AND p.status = 'live' AND p.archived_at IS NULL
     AND NOT s.dates_outside_session
     AND s.status = 'active'
     AND s.ends_at >= p_from
   ORDER BY s.starts_at, s.id;
$$;
REVOKE ALL ON FUNCTION public.buxa_public_classes_v2(p_slug text, p_session_id uuid, p_from timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.buxa_public_classes_v2(p_slug text, p_session_id uuid, p_from timestamp with time zone) TO buxa_app;

-- Class series: the price checks, then the columns.
ALTER TABLE public.class_series DROP CONSTRAINT IF EXISTS class_series_early_bird_minor_check;
ALTER TABLE public.class_series DROP CONSTRAINT IF EXISTS class_series_price_currency_check;
ALTER TABLE public.class_series DROP CONSTRAINT IF EXISTS class_series_price_minor_check;
ALTER TABLE public.class_series DROP CONSTRAINT IF EXISTS class_series_price_shape;
ALTER TABLE public.class_series DROP COLUMN IF EXISTS price_minor;
ALTER TABLE public.class_series DROP COLUMN IF EXISTS price_currency;
ALTER TABLE public.class_series DROP COLUMN IF EXISTS early_bird_minor;
ALTER TABLE public.class_series DROP COLUMN IF EXISTS early_bird_until;

-- Classes (rows of `sessions`): the price checks, then the columns.
ALTER TABLE public.sessions DROP CONSTRAINT IF EXISTS sessions_early_bird_minor_check;
ALTER TABLE public.sessions DROP CONSTRAINT IF EXISTS sessions_price_currency_check;
ALTER TABLE public.sessions DROP CONSTRAINT IF EXISTS sessions_price_minor_check;
ALTER TABLE public.sessions DROP CONSTRAINT IF EXISTS sessions_price_shape;
ALTER TABLE public.sessions DROP COLUMN IF EXISTS price_minor;
ALTER TABLE public.sessions DROP COLUMN IF EXISTS price_currency;
ALTER TABLE public.sessions DROP COLUMN IF EXISTS early_bird_minor;
ALTER TABLE public.sessions DROP COLUMN IF EXISTS early_bird_until;

-- Registration places: the price snapshot taken at submission, with its checks.
ALTER TABLE public.registration_classes DROP CONSTRAINT IF EXISTS registration_classes_price_currency_check;
ALTER TABLE public.registration_classes DROP CONSTRAINT IF EXISTS registration_classes_price_minor_check;
ALTER TABLE public.registration_classes DROP CONSTRAINT IF EXISTS registration_classes_price_shape;
ALTER TABLE public.registration_classes DROP COLUMN IF EXISTS price_minor;
ALTER TABLE public.registration_classes DROP COLUMN IF EXISTS price_currency;
ALTER TABLE public.registration_classes DROP COLUMN IF EXISTS early_bird_applied;
