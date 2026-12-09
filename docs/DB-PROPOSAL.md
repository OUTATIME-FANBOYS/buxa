# Database proposal: naming, keys, indexes and scale

Status: proposal, with step 1 in progress on `v0.5/docs/release-plan-and-mockup`.
Measured on the local dev database (PostgreSQL 16.16, about 50 tables, seeded data). Production size is not known here, so every
scale claim below is a plan to verify with production statistics, not a measurement.

## 1. One vocabulary: camp everywhere

The app says **camp**. The database says **org**. Users see one word and the schema uses another, so every query, policy and
function needs a translation in the reader's head.

Proposed map:

| Today | Proposed |
|---|---|
| `orgs` | `camps` |
| `org_id` (column) | `camp_id` |
| `org_members` | `camp_members` |
| `current_org()` | `current_camp()` |
| `withOrg` (code) | `withCamp` |

Rules:

- A **camp** is the tenant. A **user** is a login. A **person** is a human record (a camper, a guardian, a teacher).
- `member` is overloaded: `org_members` (camp staff), `project_members` (board access) and `memberships` (camp enrolment).
  Proposal: `camp_staff`, `project_members` (kept, it is board access), and `camp_memberships`. **Decision needed.**

Delivery: a series of numbered migrations that rename, then one code change that renames the same names. Migrations already
applied are never edited. The rename ships with its tests in one branch.

## 2. Keys

- **Camp-first keys.** Tenant tables should be keyed `(camp_id, id)` so every lookup and index starts with the camp. Several tables do
  not: `person_roles`, `session_instructors`, `project_members` and `registration_sessions` key on their links alone.
- **Time-ordered IDs for new tables.** Most primary keys are `gen_random_uuid()`, which is random and scatters inserts across the
  index. PostgreSQL 16 has no `uuidv7()`, so generate them in the app or with a small plpgsql function. Only new tables switch; old
  keys stay.
- **Composite foreign keys everywhere a child belongs to a camp.** The task tables already do this. Extending it to registrations,
  enrolments, instructors and the rest means a cross-camp reference fails in the database, not in the app.
- **Mixed key styles** (`users`, `orgs`, `rate_limits` and `schema_migrations` have no generated `id`). Keep them, but document why in
  the table comment.

## 3. Foreign keys and indexes

- **Index every foreign key (step 1, in progress).** The audit found 54 foreign keys with no index on their columns. Each one is a
  delete or update that scans its child table and holds locks while it does. Migration `0015_foreign_key_indexes.sql` adds all 54,
  with the camp column leading where the key has one. A test (`libs/db/test/foreign-key-indexes.pg.test.ts`) fails the build when a
  new foreign key ships without an index.
- **Partial indexes for live rows.** Most queries want unarchived or undeleted rows. For example
  `(camp_id, board_id, position) WHERE NOT archived` on tasks. Smaller, and the planner uses them when the query repeats the filter.
- **Unused indexes: drop later, not now.** Several have never been scanned, but this is a dev database with little traffic. Check
  production statistics for a few weeks before dropping anything.

## 4. Duplicates and overlaps

- **Calendar tokens** are split across `camp_calendar_tokens` and `member_calendar_tokens`. Both hold the same kind of secret, split
  only by owner. Proposal: one table with an owner column. Both are nearly empty today, so the merge is cheap now.
- **Age, capacity and ratio fields** repeat on `classes`, `class_series` and `groups`. `class_series` has 1,596 rows for 623 classes.
  Proposal: decide whether a series is needed at all, or whether its dates belong on the class. **Decision needed.**
- **`assignments` and `session_instructors`** both link a person to a session. `assignments` already has a role column, so teacher
  links probably belong there. `session_instructors` has one row and `assignments` has none, so check which one the code reads before
  choosing. **Decision needed.**

## 5. Scale and latency

- **Partition append-only tables by month:** `audit_log`, `board_activity`, `check_ins`, `notifications` and `rate_limits`. Retention
  becomes dropping a partition, which is cheap and matches the purge rules.
- **Keep row-level security cheap.** Write policies as `(select current_camp())` so PostgreSQL evaluates it once per statement, not
  once per row. Mark helper functions `STABLE`. Confirm with `EXPLAIN` on the board and list screens.
- **Read replicas** for exports and reports, once the data is large enough to matter.
- **Sharding: not yet.** Camp-first keys and indexes are what make sharding by camp possible later. Sharding now adds cost with no
  measured need.

## 6. Order of work

1. **Foreign-key indexes** (migration `0015`, test). Low risk, no behaviour change. In progress.
2. **Duplicates and overlaps** (section 4). Needs the three decisions above.
3. **Camp naming** (section 1). Large: touches migrations, functions, policies, code and tests. Own branch, own review.
4. **Camp-first keys and time-ordered IDs** for new tables. Needs step 3 first.
5. **Partitioning** (section 5) once production sizes are known.

## Decisions needed

1. Is `member` split into `camp_staff` and `camp_memberships` (section 1)?
2. Is `class_series` needed, or do its dates belong on `classes` (section 4)?
3. Is `assignments` or `session_instructors` the one to keep (section 4)?
4. Go ahead with the camp rename as its own branch after step 1 (section 6)?
