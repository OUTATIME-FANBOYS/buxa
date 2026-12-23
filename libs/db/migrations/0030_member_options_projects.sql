-- Adds the projects.read option: an admin lets an instructor in the teaching view read the project boards (tasks:read). The option is
-- off by default and can be turned on only for a teaching-view person, by the same buxa_set_member_option path as check-in.
-- The CHECK on option_key was written for one option; it now lists both. Existing rows keep their values.
-- drop-approved: v0.6 (the constraint is replaced, not removed, and no code reads the old list)

ALTER TABLE public.member_options DROP CONSTRAINT member_options_option_key_check;
ALTER TABLE public.member_options
  ADD CONSTRAINT member_options_option_key_check
  CHECK (option_key = ANY (ARRAY['teacher.check_in_out'::text, 'projects.read'::text]));
