-- The camp's default staff ratio: campers per staff member, used to prefill new groups. Null means the camp has no default.
-- It changes nothing about placement: each group keeps its own ratio, and the placement rules read only the group's ratio.
-- Reversing: ALTER TABLE public.orgs DROP CONSTRAINT orgs_default_ratio_campers_check, DROP COLUMN default_ratio_campers;
-- (nothing reads the column yet, so dropping it loses no behaviour).

ALTER TABLE public.orgs ADD COLUMN default_ratio_campers integer;

ALTER TABLE public.orgs
  ADD CONSTRAINT orgs_default_ratio_campers_check
  CHECK (default_ratio_campers IS NULL OR (default_ratio_campers >= 1 AND default_ratio_campers <= 100));
