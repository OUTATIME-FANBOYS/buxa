# Database proposal: naming, keys, indexes and scale

Status: proposal, with step 1 in progress on `v0.5/docs/release-plan-and-mockup`.
Measured on the local dev database (PostgreSQL 16.16, about 50 tables, seeded data). Production size is not known here, so every
scale claim below is a plan to verify with production statistics, not a measurement.

## 1. One vocabulary: camp everywhere

The app says **camp**. The database says **org**. Users see one word and the schema uses another, so every query, policy and
function needs a translation in the reader's head.

Proposed map:

| Today             | Proposed         |
| ----------------- | ---------------- |
| `orgs`            | `camps`          |
| `org_id` (column) | `camp_id`        |
| `org_members`     | `camp_members`   |
| `current_org()`   | `current_camp()` |
| `withOrg` (code)  | `withCamp`       |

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
- **`assignments` and `session_instructors`** both link a person to a session, but they mean different things. `assignments` is a
  camper placement in a group and room; `session_instructors` is staff on a class. Teacher links stay in `session_instructors` (see
  decision 4).

## 5. Scale and latency

- **Partition append-only tables by month:** `audit_log`, `board_activity`, `check_ins`, `notifications` and `rate_limits`. Retention
  becomes dropping a partition, which is cheap and matches the purge rules.
- **Keep row-level security cheap.** Write policies as `(select current_camp())` so PostgreSQL evaluates it once per statement, not
  once per row. Mark helper functions `STABLE`. Confirm with `EXPLAIN` on the board and list screens.
- **Read replicas** for exports and reports, once the data is large enough to matter.
- **Sharding: not yet.** Camp-first keys and indexes are what make sharding by camp possible later. Sharding now adds cost with no
  measured need.

## 6. Enrolment lifecycle: purchase is not participation

Two concepts that the database currently mixes must be separate tables:

- **Purchase:** what the camper paid for. One per camper per session. Holds the price, discount and payment status. It never changes
  when the schedule changes.
- **Participation:** where the camper actually is. One row per camper per class meeting. It is derived from the camper's enrolment
  lines, and it is what attendance and check-in refer to.

Lifecycle, with the table each step writes to:

| Step                          | Writes to                                               | Notes                                                                                                                                                          |
| ----------------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Parent registers           | `registrations`                                         | The application form. Exists today (333 rows).                                                                                                                 |
| 2. Seat reserved at checkout  | `seat_holds`                                            | Temporary, expires. Exists today (396 rows).                                                                                                                   |
| 3. Payment                    | `purchases` (renamed from `session_purchases`)          | One per camper per session. Price and discount snapshot. Payment status moves here from `registration_classes`, since money is per session at launch.          |
| 4. Camper assigned to classes | `enrolment_lines` (renamed from `registration_classes`) | One line per class the purchase covers. At launch, every class in the session is added automatically. The line holds no money.                                 |
| 5. Schedule generated         | `class_meetings` (renamed from `sessions`)              | One row per class per date, from the class's weekday pattern.                                                                                                  |
| 6. Participation derived      | `meeting_participants` (new)                            | One row per camper per meeting, created from the camper's enrolment lines. A trigger rejects a row whose time overlaps another meeting the camper already has. |
| 7. Attendance                 | `meeting_attendance` (new)                              | Did the camper attend this meeting. Separate from the gate.                                                                                                    |
| 8. Check-in and out           | `check_ins` (exists, 16 rows)                           | Arrival and departure at the gate, per day. Not the same as class attendance.                                                                                  |
| 9. Notifications              | `notifications` (exists)                                | Driven by events from steps 3 to 8, not written by hand.                                                                                                       |
| 10. Reporting                 | views over the tables above                             | Read-only. Reports never read the purchase to answer a schedule question, or the schedule to answer a money question.                                          |

Rules this gives us:

- **Launch sells whole sessions**, so the purchase creates all its enrolment lines at once. **Custom choice later** adds lines one by
  one, with the same overlap check. The structure supports it now, and no table changes when it ships.
- **Seats are counted on the purchase** at launch. When custom choice ships, seats move to the line for classes that have a limit of
  their own. That is a decision for then, not now.
- **Overlap is a database rule**, enforced in `meeting_participants`, so no code path can break it.

What the code shows (step 2, read from the server and web code):

- **`enrolments`** (125 rows: 86 enrolled, 3 waitlisted, 36 cancelled) is the seat table. Registration, seat holds, class capacity,
  waitlists and attendance all read it, and it carries `series_id`. It is not a small placement table, so folding it into
  participation is a large change touching most of the registration and class code. Plan: keep it as the seat record for a purchase
  at launch, and retire it only once `meeting_participants` covers every read. Do not rename it in the same step.
- **`memberships`** (41 rows) is a camp season pass: 40 rows are the "Season pass" plan with no session attached. It is not a session
  purchase. It stays a membership, which settles the `camp_memberships` name (section 1).
- **`assignments`** (0 rows) is keyed on `session_id` in the attendance and group code, and the class-deletion code counts it by
  session. Moving it to the class touches those reads as well.

## 7. Order of work

1. **Foreign-key indexes** (migration `0015`, test). Low risk, no behaviour change. Done in `7bf0e0fd`, not yet applied to the shared
   database.
2. **Read the overlapping tables** (`enrolments`, `memberships`, `registration_classes`, `session_purchases`) to confirm what each one
   does in the code. No schema change until this is done.
3. **Lifecycle tables** (section 6): split purchase from participation, add `meeting_participants` with the overlap trigger, and add
   `meeting_attendance`. Needs the decisions below.
4. **Duplicates and overlaps** (section 4): calendar tokens, `class_series`, `assignments` versus `session_instructors`.
5. **Camp naming** (section 1). Large: touches migrations, functions, policies, code and tests. Own branch, own review. Done after
   steps 3 and 4, so the tables are not renamed twice.
6. **Camp-first keys and time-ordered IDs** for new tables. Needs step 5 first.
7. **Partitioning** (section 5) once production sizes are known.

## Decisions

Decided:

1. `member` splits into `camp_staff` and `camp_memberships`. `memberships` is the season pass, and `camp_memberships` is accurate.
2. **Recommended, for you to confirm:** `session` is the top-level thing a camp sells, with its price, dates and seats. The current
   `sessions` table (a dated run of a class) becomes `class_meetings`. This matches the UI you built, and camp language.
3. `class_series` is removed, and its weekday pattern moves onto the class.
4. **Revised:** teacher links stay in `session_instructors`, and `assignments` stays the camper placement table. The earlier
   recommendation to merge them was wrong. Attendance and the group rosters read `assignments` as camper placements, so a teacher
   there would appear on rosters and in the check-in flags. `session_instructors` is the right table for staff on a class.
5. Launch with whole-session purchases only, with custom choice to follow.
6. The camp rename is its own branch, after the lifecycle step and the duplicates step.
