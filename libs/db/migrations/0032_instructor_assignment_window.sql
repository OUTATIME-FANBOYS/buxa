-- Adds the instructor's own start and end dates to a class assignment (session_instructors). A missing date means no limit on that
-- side. The working days come from classes.weekdays, and the access window is the intersection of the two (docs/ROLES.md, "Instructor
-- access window"). Existing assignments have no dates, so they keep their access. The CHECK stops an end before its start.

ALTER TABLE public.session_instructors
  ADD COLUMN starts_on date,
  ADD COLUMN ends_on date;

ALTER TABLE public.session_instructors
  ADD CONSTRAINT session_instructors_window_check
  CHECK (starts_on IS NULL OR ends_on IS NULL OR ends_on >= starts_on);
