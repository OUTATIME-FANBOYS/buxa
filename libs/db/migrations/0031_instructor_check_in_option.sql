-- Renames the check-in option from teacher.check_in_out to instructor.check_in_out. Instructor and teacher are the same person in
-- Buxa, and the permissions use the instructor word everywhere (docs/ROLES.md). Existing rows are renamed, so no one loses the option.
-- The CHECK on option_key lists the new key in place of the old one. projects.read is unchanged.
-- drop-approved: v0.7 (the constraint is replaced, not removed; existing rows are renamed, and no code reads the old key after this)

ALTER TABLE public.member_options DROP CONSTRAINT member_options_option_key_check;

UPDATE public.member_options
   SET option_key = 'instructor.check_in_out'
 WHERE option_key = 'teacher.check_in_out';

ALTER TABLE public.member_options
  ADD CONSTRAINT member_options_option_key_check
  CHECK (option_key = ANY (ARRAY['instructor.check_in_out'::text, 'projects.read'::text]));
