-- Staff board, slice 3: a task version for conflict detection. A task starts at version 1. Each successful update or move of a
-- task adds 1 in the same transaction as the write, so a client that sends the version it last saw can tell when someone else
-- changed the task first (the update is then refused with a conflict and nothing is written). Only tasks carry a version.
-- The column is added with a default, so existing rows read as version 1. Row-level security and grants are unchanged: the
-- version is a column of tasks, which the staff update policy already covers.

ALTER TABLE public.tasks ADD COLUMN version integer DEFAULT 1 NOT NULL;
ALTER TABLE public.tasks ADD CONSTRAINT tasks_version_check CHECK (version >= 1);
