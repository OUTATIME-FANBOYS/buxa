-- Staff board, seed marker (docs/phases/05-staff-board.md, scripts/seed-boards).
--
-- The mock boards for development are inserted by `npm run seed:boards`, through the same service layer the screens use. Their rows
-- must be told apart from rows people create, so that `npm run seed:boards:reset` deletes only what the seed made. Each row the seed
-- creates is tagged here with the seed's marker. The app never writes this column: no repository insert sets it, and the tag is set
-- only by the seed script, through the migration login, after the service has created the row. Null means a row a person (or the app)
-- created, which is the value of every row that exists today, so the column is additive and changes no existing data.
--
-- Additive only: no policy, grant or constraint on existing columns changes. The app role does not read this column.

ALTER TABLE public.boards ADD COLUMN seed_marker text;
ALTER TABLE public.board_columns ADD COLUMN seed_marker text;
ALTER TABLE public.tasks ADD COLUMN seed_marker text;
ALTER TABLE public.subtasks ADD COLUMN seed_marker text;
ALTER TABLE public.task_comments ADD COLUMN seed_marker text;
ALTER TABLE public.board_activity ADD COLUMN seed_marker text;
ALTER TABLE public.project_members ADD COLUMN seed_marker text;

ALTER TABLE public.boards ADD CONSTRAINT boards_seed_marker_check CHECK (seed_marker IS NULL OR length(seed_marker) <= 40);
ALTER TABLE public.board_columns ADD CONSTRAINT board_columns_seed_marker_check CHECK (seed_marker IS NULL OR length(seed_marker) <= 40);
ALTER TABLE public.tasks ADD CONSTRAINT tasks_seed_marker_check CHECK (seed_marker IS NULL OR length(seed_marker) <= 40);
ALTER TABLE public.subtasks ADD CONSTRAINT subtasks_seed_marker_check CHECK (seed_marker IS NULL OR length(seed_marker) <= 40);
ALTER TABLE public.task_comments ADD CONSTRAINT task_comments_seed_marker_check CHECK (seed_marker IS NULL OR length(seed_marker) <= 40);
ALTER TABLE public.board_activity ADD CONSTRAINT board_activity_seed_marker_check CHECK (seed_marker IS NULL OR length(seed_marker) <= 40);
ALTER TABLE public.project_members ADD CONSTRAINT project_members_seed_marker_check CHECK (seed_marker IS NULL OR length(seed_marker) <= 40);
