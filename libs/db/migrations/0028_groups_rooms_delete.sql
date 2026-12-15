-- Groups and rooms can be deleted from the groups and rooms page. The app role had select, insert and update only. This adds delete
-- on the two tables. Row-level security already limits every row to the camp's own org, so the grant does not widen access. The app
-- deletes a group or room only when no assignment refers to it (active or ended); the database's foreign keys stay the backstop.
GRANT DELETE ON TABLE public.groups, public.rooms TO buxa_app;
