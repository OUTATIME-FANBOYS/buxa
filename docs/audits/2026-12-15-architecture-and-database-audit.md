# Architecture and database audit, 2026-12-15

Read-only. No application code, tests or configuration were changed. This is the audit that closes Phase 5, as `README.md` asks for. The recommendations are at the end, in [Recommendations](#recommendations).

- **Audited commit:** `18e8b4f7` (`develop`, the same commit as `Phase6` at the time). Line numbers below describe that commit.
- **Brief:** a code, architecture and database audit: boundaries and coupling, schema and migrations, queries and indexes, transactions and concurrency, resilience, testability, security, and the AI assistant's control loop. Findings carry a path and line, and the evidence is something I read.
- **Method:** `grep` over `layers/`, `libs/` and `apps/web`; two throwaway scripts (a migration parser and an import-graph builder, not kept in the repo); reading the files cited. I did not start a database, run `EXPLAIN`, run the test suites, or run `npm audit`.
- **Compared against:** the three earlier audits in `history/`. The comparison is in "Against the earlier audits" below. I re-checked the old items I name there against today's code, and I say which ones I did not re-check.

## Summary

**Health: needs targeted refactoring.** The database layer is disciplined. The weak points are one access path that skips the services layer (the parent portal), time-zone logic that three audits in a row have flagged and that has grown, and operational hardening that does not exist yet (timeouts, and a migration guard that covers drops but not renames).

| Severity | Count | IDs          |
| -------- | ----- | ------------ |
| High     | 1     | A-01         |
| Medium   | 5     | A-02 to A-06 |
| Low      | 3     | A-07 to A-09 |

| ID   | Severity | Title                                                                                 | Decision       |
| ---- | -------- | ------------------------------------------------------------------------------------- | -------------- |
| A-01 | High     | Parent portal queries are unscoped and skip the services layer                        | Proposed       |
| A-02 | Medium   | The row-level security membership helper may run once per row (inferred)              | Proposed       |
| A-03 | Medium   | No statement, lock or idle-in-transaction timeouts on the app pool                    | Proposed       |
| A-04 | Medium   | The migration guard covers drops, not renames, and the runner cannot go online        | Proposed       |
| A-05 | Medium   | The camp's time zone is decided at about 40 call sites, and one rule has three copies | Proposed       |
| A-06 | Medium   | An accepted project invite makes an outside person a camp viewer                      | Owner decision |
| A-07 | Low      | Small N+1 patterns on read paths                                                      | Proposed       |
| A-08 | Low      | Dynamic SQL fragments are safe by convention only                                     | Proposed       |
| A-09 | Low      | A hub module and a service locator                                                    | Proposed       |

"Proposed" means a suggested change that the owner has not yet accepted, deferred or rejected, as in the earlier audits.

## Findings

### A-01 (High): parent portal queries are unscoped and skip the services layer

- **Where:** `layers/server/src/guardian/guardianPortal.ts` (`guardedChildren` :124, `childDetail` :141, `childMemberships` :185, `childRegistrations` :203). `apps/web/app/parent/page.tsx:12-14` and the other `app/parent/*` pages. Policies: `libs/db/migrations/0001_baseline.sql:4549` (`people_tenant`) and `0023_parent_portal.sql:73` (`people_guardian_read`).
- **Evidence:**

  ```text
  guardedChildren: SELECT … FROM people WHERE archived_at IS NULL        (no household condition)
  childDetail:     SELECT …, emergency_contact_phone … FROM people WHERE id = $1
  people_tenant:   USING (org_id = current_org() AND is_member(org_id) IS NOT NULL)
  people_guardian_read: permissive; its own comment says it "adds rows for a guardian and nothing else"
  parent/page.tsx:12-14: "row-level security returns no children for it"
  grep for assertAllowed | can( | authorize in guardian/ and app/parent/: no matches
  libs/db/test/parent-portal.pg.test.ts: "a staff login keeps its staff access" is the only mixed-role case
  ```

  The `app/parent/*` pages import `@buxa/server/guardian/guardianPortal` in 9 places and pass it `getRuntime().pool`, so no service and no `assertAllowed` sits between the page and the SQL.

- **Impact:** policies of the same kind are OR-ed. A login that is a camp member and also a guardian in the same camp already sees every `people` row through `people_tenant`, so `/parent` lists everyone in that camp and `/parent/children/[personId]` returns any person's emergency contact. Staff can read the same data on staff screens, so this is not a new disclosure to that person. It does break the rule in `docs/specs/parent-portal.md` that a login with both a staff role and a guardian link keeps both paths separate, and the page comment states the opposite of what happens. It involves minors' contact details. A-06 widens who has a camp membership at all.
- **Severity note:** broken object-level authorization is usually rated critical. I rated it High because the leak needs a login that holds both roles in one camp.
- **Fix:** add `AND public.guardian_can_see_person(id)` (or `person_id`) to the four queries. Then move the module behind a service that calls `assertAllowed`, so the pages stop holding a pool. Add a Postgres test with one login that is both staff and guardian.
- **Check:** that test passes, and `grep -rn "getRuntime().pool" apps/web/app` returns nothing for the parent pages.

### A-02 (Medium): the row-level security membership helper may run once per row (inferred)

- **Where:** `libs/db/migrations/0001_baseline.sql:1600` (`is_member`) and 20 of the 47 baseline `CREATE POLICY` statements, for example `check_ins_tenant`, `classes_tenant`, `class_series_tenant`.
- **Evidence:**

  ```text
  is_member(p_org uuid): LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','public'
  policy: USING ((org_id = current_org()) AND (is_member(org_id) IS NOT NULL))
  0017_calendar_tokens.sql:40 already uses: (SELECT public.is_member(public.current_org()))
  ```

- **Impact:** a `SECURITY DEFINER` function with a `SET` clause cannot be inlined, and the argument is the row's own `org_id`, so Postgres should call it per row scanned and look up `org_members` each time. Large reads pay for it. This is inferred from how Postgres treats such functions. I did not measure it. The cached form in 0017 suggests the authors know the pattern.
- **Fix:** measure first. Run `EXPLAIN (ANALYZE, BUFFERS)` on `SELECT … FROM people` as `buxa_app` against a seeded camp of about 10,000 people. If the calls show up, replace the per-row form with `(SELECT public.is_member(public.current_org())) IS NOT NULL` in one migration (each policy already has `org_id = current_org()`).
- **Check:** the same `EXPLAIN` before and after, plus the existing RLS and seed-upgrade tests.

### A-03 (Medium): no statement, lock or idle-in-transaction timeouts on the app pool

- **Where:** `layers/server/src/shared/runtime.ts:102`; `libs/db/src/tenant.ts` (`transaction`, `withOrg`); `layers/server/src/shared/config.ts:14` (`DB_POOL_MAX` default 10).
- **Evidence:**

  ```text
  new pg.Pool(poolConfigFor(config.databaseUrl, { max: config.dbPoolMax, connectionTimeoutMillis: 5000 }))
  grep for statement_timeout | lock_timeout | idle_in_transaction_session_timeout across layers/, libs/, apps/, scripts/: no matches
  ```

- **Impact:** `transaction()` holds a pooled connection until its callback settles, and the code takes row locks in about 20 files (`FOR UPDATE`, including `enrol()`'s class lock). One stuck lock or slow statement pins a connection, and a pool of 10 can be exhausted, after which requests fail after 5 seconds. I could not see whether the host (Supabase or its pooler) sets a role-level default, so check that first.
- **Fix:** set the three timeouts through the pool's `options`, or with `SET LOCAL` inside `withOrg`. Add a test that holds a lock on one connection and checks the second request fails fast with a mapped error.

### A-04 (Medium): the migration guard covers drops, not renames, and the runner cannot go online

- **Where:** `libs/db/test/migration-drops.test.ts` (the guard); `docs/CONTRIBUTING.md:58-59` (the rule); `libs/db/migrations/0019_rename_class_tables.sql:14-20`; `libs/db/src/migrate.ts:42` (each file inside `BEGIN`).
- **Evidence:**

  ```text
  migration-drops.test.ts: DROP = /\bDROP\s+(FUNCTION|COLUMN|TABLE|TYPE|POLICY|TRIGGER|VIEW|INDEX|CONSTRAINT)\b/i
  0019:14   "Everything here is a rename or a body replacement, so no DROP is needed."
  0019:16   ALTER TABLE public.sessions RENAME TO class_meetings;
  0019:17   ALTER TABLE public.classes RENAME TO sessions;
  migrate.ts:42   await c.query('BEGIN'); … COMMIT   (CREATE INDEX CONCURRENTLY cannot run inside a transaction)
  ```

- **Impact:** this is the November finding (principal audit section 5, item 5) in a new form. The guard fixed the pattern that audit named. A hard rename breaks the release still running during a deploy, exactly as the drop did, and the guard cannot see it. Today the tables are small and `0008_purge_per_camp.sql:20` says no real camp uses the data yet, so this is acceptable now. It will not be once real data exists, and the runner has no way to build an index without locking the table.
- **Fix:** extend the guard's pattern to `RENAME TO` and `RENAME COLUMN`, with the same `-- drop-approved:` style marker. Before the first real camp, give the runner a per-file opt-out of the transaction (for example a `-- no-transaction` header) so concurrent index builds are possible.
- **Check:** the guard fails on a test migration containing a rename without a marker.
- **Correction to my earlier chat summary:** I cited `0004` (`DROP COLUMN`) as a risk. It carries `-- drop-approved: v0.4` and passes the guard, so it is not a finding.

### A-05 (Medium): the camp's time zone is decided at about 40 call sites, and one rule has three copies

- **Where:** `layers/shared/src/time.ts` (the formatters); `layers/server/src/shared/campDay.ts:15`, `libs/domain/src/attendance/autoCheckOut.ts:17` and `libs/domain/src/classes/import/campTime.ts:12` (three copies of `zoneOffsetMs`); `libs/domain/src/classes/refusals.ts:15-17` (`hour12: false`); `apps/web/app/parent/clock.ts` and `parentView.ts`.
- **Evidence:**

  ```text
  126 raw Intl.DateTimeFormat or `timeZone:` sites across about 45 non-test files
  time.ts doc comment: "Every formatter takes its zone explicitly … Which zone is passed is the caller's decision"
  recent fixes of the same bug: d9d2a0d5 (guardian times used the wrong zone), 8d79ddfa (summary used the wrong zone)
  ```

- **Impact:** the rule "which zone applies" is re-decided by each caller, and each wrong choice has shipped as a bug. The November audits flagged the copied zone logic twice (principal audit section 7, items 5 and 6, and the architecture review's "deepen the camp context"). It has since grown from two copies of `zoneOffsetMs` to three.
- **Fix:** step one, no behaviour change: move the three `zoneOffsetMs` copies and `localDayStart` into one domain module and point the callers at it, with characterisation tests. Step two: build one camp clock value per request (camp zone, clock format, viewer zone) and pass it to screens and services. Domain functions then take camp days and instants, never a zone string.
- **Check:** `grep -rn "Intl.DateTimeFormat" layers libs apps/web --include=*.ts --include=*.tsx` outside the clock module and the tests falls from 126 to a small number agreed after step one.

### A-06 (Medium, owner decision): an accepted project invite makes an outside person a camp viewer

- **Where:** `libs/db/migrations/0020_project_invites.sql:120`; `libs/db/migrations/0001_baseline.sql:4549` (`people_tenant`); `docs/adr/0003-access-identity-and-lifecycles.md` point 2.
- **Evidence:**

  ```text
  0020:120  INSERT INTO public.org_members (org_id, user_id, role) VALUES (v_invite.org_id, v_user, 'viewer') ON CONFLICT … DO NOTHING
  people_tenant: any is_member(org_id) role may read every people row (DB level)
  ADR 0003 point 2: "an outside participant [may] hold a login with project access and no camp role"
  ```

- **Impact:** every outside invitee becomes a camp member, which is what the database uses to decide who may read `people`. At the application level the viewer redactions from the November audit still apply, and I did not re-read them. At the database level the invitee has the same row access as any member. It also makes A-01 reachable by more logins. The ADR is still marked proposed and describes the opposite.
- **Decision needed:** either the invite should not add an `org_members` row (and project access should stand on `project_members` alone), or the ADR should be amended to say invitees are viewers, with `people_tenant` narrowed so a viewer cannot read children's rows at the database level.

### A-07 (Low): small N+1 patterns on read paths

- **Where:** `layers/server/src/guardian/guardianPortal.ts:217` (a files query per registration); `layers/server/src/registration/PgRegistrationPlaces.ts:417-418` (`countTaken` per class in `placementStockOf`). The kanban reorder loops (`PgKanbanWrites.ts:285`, `:449`) update each sibling but skip unchanged rows (`AND position <> $2`), so they are fine.
- **Impact:** each is bounded by a child's registrations or a session's classes, so the cost is a few dozen round trips inside one transaction.
- **Fix:** one grouped query with `= ANY($1::uuid[])` for each.

### A-08 (Low): dynamic SQL fragments are safe by convention only

- **Where:** `layers/server/src/people/PgPersonQueries.ts:59`; `layers/server/src/attendance/PgCheckInQueries.ts:74`; `layers/server/src/people/PgPersonWrites.ts:75`.
- **Evidence:** `queryPeople(db, where: string, …)` builds `${SELECT_PEOPLE} ${where} ${ORDER_PEOPLE} ${limitClause}`. The callers I read (`PgPersonQueries.ts:71, 78, 105`) pass literals with `$n` placeholders, and `LIMIT` is a parameter. I did not read every caller of `queryCheckIns`.
- **Impact:** no injection today. A future caller that interpolates user input would open one.
- **Fix:** type `where` as a branded fragment that only a tagged helper creates, and add a lint rule against template literals in `db.query` arguments outside these builder files.

### A-09 (Low): a hub module and a service locator

- **Where:** `layers/server/src/shared/runtime.ts` (imported by 106 of 552 source files); `apps/web/app/parent/*`.
- **Impact:** the pages obtained a raw pool through `getRuntime().pool`, which is how A-01 became possible. Tests are not blocked, because a runtime harness exists.
- **Fix:** stop exposing `pool` to `apps/web`, and add a `no-restricted-imports` rule so the web app cannot import `Pg*` modules or `guardian/guardianPortal`. This follows from the A-01 fix.

## Against the earlier audits

Sources: `2026-11-16-security-and-code-audit.md` (S-, 2026-11-16), `2026-11-18-principal-audit.md` (P section and item), `2026-11-19-architecture-review.html` (the seven candidates). The migration numbers in the November documents (for example 0013 to 0020) appear to refer to files that were later squashed into `0001_baseline.sql` (the comment in `libs/db/test/migration-drops.test.ts` says the shipped migrations that dropped objects were squashed), so they do not match the files today. I did not trace the renumbering.

### Fixed or closed, checked today

| Earlier item                                              | Evidence now                                                                                                                                                                                                             |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| S-06 request connection bypasses RLS                      | `libs/db/src/tenant.ts:57` runs `assertRestrictedLogin` in production; `libs/db/src/migrate.ts:14` requires `MIGRATION_DATABASE_URL` with no fallback to the app login. Closed.                                          |
| S-13 pooled connection released after a failed rollback   | `libs/db/src/tenant.ts` destroys the connection and rethrows with the cause.                                                                                                                                             |
| S-16 missing camp becomes a 500                           | `layers/server/src/shared/errors.ts:25` maps `isOrgNotFound`. The security audit's status table still says Open, so that table is stale.                                                                                 |
| P5 item 3 and 8: definer functions and their grants       | `libs/db/test/security-definer-catalogue.test.ts` fails if a definer function takes a user or actor id (except named targets), has no pinned `search_path`, or is executable by PUBLIC. My script found 71 of 71 pinned. |
| P8 item 1: the production migration path never runs in CI | `.github/workflows/ci.yml:188` (migrate-only) and `:223` (build) run `scripts/vercel-build.ts`.                                                                                                                          |
| P8 item 3: migrations only tested on an empty database    | `libs/db/test/migration-seed-upgrade.pg.test.ts` exists, and it is one of the most-changed files in the last six weeks of history.                                                                                       |
| P4 item 2: N+1 in household listing                       | `layers/server/src/people/PgHouseholds.ts:47` (`withMembersMany`), used at `:67`, `:84`, `:98`.                                                                                                                          |
| P3 sync and persistence data-loss items                   | The files are gone: no `sync.ts` anywhere in `layers/` or `apps/`, and no `agents/` folder under `layers/server/src`. The staff board now lives in the database (PR #482). I did not re-check each of the 13 items.      |

### Still open, checked today

| Earlier item                                   | Evidence now                                                                                                                                      | Change since                                                    |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| S-09 conflict message names another account    | `layers/server/src/users/UserRepository.ts:9`                                                                                                     | Unchanged                                                       |
| S-21 CSV export is a GET                       | `apps/web/app/(app)/camp/(operations)/attendance/export/route.ts:4`                                                                               | Unchanged, read-only                                            |
| `vitest` major upgrade                         | `package.json:61` is `^2.1.9`. I did not run `npm audit`, so whether the advisories remain is not re-checked.                                     | Unchanged                                                       |
| P5 item 5 migrations break the running release | A-04: the drop guard exists, renames are not covered                                                                                              | Partly fixed, repeated                                          |
| P4 item 4 user upsert writes on every request  | `libs/db/migrations/0001_baseline.sql:1410` `DO UPDATE SET email = EXCLUDED.email` is unconditional                                               | Unchanged                                                       |
| P4 item 5 a transaction per repository call    | `libs/db/src/tenant.ts:57-63`; 330 `withOrg(` call sites                                                                                          | Unchanged; the earlier audit said not to start here (high risk) |
| P4 item 6 the connection pool as a limit       | `config.ts:14` (10), `runtime.ts:102` (5 s). A-03 is the related new finding.                                                                     | Unchanged                                                       |
| P2 items 2 and 3 two error models              | `layers/server/src/classes/outcome.ts` (`attempt`) and `layers/server/src/shared/errors.ts` (`guard`) both remain                                 | Unchanged                                                       |
| P2 item 8 and P7 item 1 two `Role` types       | `layers/shared/src/kanban/types.ts:34` and `libs/domain/src/permissions.ts:10`                                                                    | Unchanged (paths moved)                                         |
| P7 item 5 refusal text ignores 12 or 24 hour   | `libs/domain/src/classes/refusals.ts:15,17` `hour12: false`                                                                                       | Unchanged                                                       |
| P7 items 5 and 6 zone logic copied             | A-05: three copies of `zoneOffsetMs`                                                                                                              | Worse (two copies in November)                                  |
| P7 item 7 two UUID checks disagree             | `libs/domain/src/ids.ts:1` custom regex against 33 `.uuid()` calls in `libs/contracts/src` (16 by the November count, so the counting may differ) | Unchanged or grown                                              |
| P7 item 8 response schemas never enforced      | No production use of `MeSchema`, `MembersSchema`, `ArchivedCampsSchema` or `ErrorBodySchema` found (names checked only)                           | Unchanged                                                       |

### Not re-checked today

S-01 to S-05, S-07 (a limiter exists in `layers/server/src/shared/rateLimit`, but I did not check each endpoint), S-08, S-10 to S-12, S-14, S-15, S-17 to S-20, P5 items 1, 2, 6 and 7, P4 item 1 (the pickup call sites moved to `layers/server/src/attendance/createAttendanceService.ts:231` and `:320`), P4 items 3 and 7 to 12, P1 (web components), P2 items 1 and 4 to 10 (the shared barrel is now 99 lines at `layers/shared/src/index.ts`, but its coupling is not re-measured), P6 (styles), and the architecture review's overlay, report and camper-rule candidates. The November status tables stand for these, at the confidence they carried.

## Repeated themes

1. **Time zones, three audits running.** Flagged on 2026-11-18 (P7 items 5 and 6) and 2026-11-19 (the first architecture candidate), still open, and worse (A-05). Two separate fix commits in December were this same bug. This is the strongest repeat, and it has no owner yet.
2. **Who may see children's data, applied at the wrong layer.** November's S-02 and S-03 let viewers read child attendance and custody fields, and were fixed in the services. The same class of problem returns with new access paths: the parent portal (A-01) and project invites (A-06). Each time, row-level security alone is trusted, and the tests cover the intended role and not the combination.
3. **Expand then contract.** Raised in November, the drop guard added, then Phase 5 renamed the class tables outright (A-04). A guard that names one statement does not cover the class of problem.
4. **Comments and docs that claim a protection the code does not give.** November's S-05 and S-06 were this. Now `apps/web/app/parent/page.tsx:12-14` says row-level security returns no children for a login without a link, which is false for a login that is also a member. `libs/db/src/tenant.ts:39` still cites "migration 0032" although migrations end at 0028. The security audit's status table lists S-16 as open although it is fixed.
5. **Two of everything.** Two error models, two `Role` types, two UUID definitions, three zone-offset helpers. Each is the same rule written more than once, and each was flagged in November.
6. **Round trips and connections.** A transaction per call, a pool of 10, and no timeouts (P4 items 5 and 6, A-03).
7. **N+1.** Fixed in households, reintroduced in smaller places (A-07).

## What is working well

All of this was checked today unless noted.

- **Tenancy and privilege.** All 55 tables created in the migrations have row-level security enabled and forced (script, regex-based). All 71 `SECURITY DEFINER` functions pin `search_path`, and the catalogue test enforces that and the no-PUBLIC rule going forward.
- **Application login.** In production `withOrg` refuses a login that can bypass row-level security, and it switches to the restricted role per transaction.
- **Invariants live in the database.** Examples: `check_ins_one_open_idx` (one open visit per person), `enrolments_one_active_series_idx`, and `FOR UPDATE` locking in about 20 files, with `*.race.pg.test.ts` tests against real Postgres.
- **No import cycles.** 0 cycles across 552 source files and 1,167 runtime import edges (type-only imports and `@buxa/*` alias imports excluded, so cycles through aliases are not seen).
- **Side effects stay outside transactions.** Invite emails are sent by the service after the repository call has committed.
- **The assistant is bounded.** At most two model calls per request (`layers/server/src/assistant/AssistantService.ts:225` and `:340`) and 25-row pages.
- **CI covers the migration path.** The production build path and an upgrade from seeded data both run in CI.

## Not covered

- No `EXPLAIN`, load test, or running database. A-02 and the scale statements are inferred.
- No test suite or `npm audit` run.
- Not every one of the 47 baseline policies, and none of the UI components or styles, were read.
- The idempotency of the gate-code and cron flows was not traced beyond reading the cron route's auth.
- The host's database settings (Supabase role defaults, pooler) were not visible.
- The parent-portal and project-invite findings are code reads, not exploits. I did not run them against a database.

## Recommendations

This section orders what to do, and what not to do. Each item says how to tell it is done. Nothing here has been accepted yet. The owner decides.

Effort is a rough size: **S** is under a day, **M** is a few days, **L** is more than a week.

### Do first

| #   | Do                                                                                                                                           | Finding | Effort | Done when                                                                                                                        |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------ | -------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Add `guardian_can_see_person` to the four parent-portal queries, and write the test for a login that is both staff and guardian              | A-01    | S      | The new Postgres test passes: `/parent` returns only that login's own children, and `childDetail` for another child returns null |
| 2   | Decide whether an accepted project invite should create a camp membership (see "Owner decisions"), then change the invite flow or the policy | A-06    | M      | The decision is written into ADR 0003, and a test shows an invitee cannot read `people` rows outside what the decision allows    |
| 3   | Set `statement_timeout`, `lock_timeout` and `idle_in_transaction_session_timeout` on the app pool, after checking what the host already sets | A-03    | S      | A test holds a lock on one connection and the second request fails fast with a mapped error instead of hanging                   |

Why these three: they are the only findings that touch children's data or can take the service down, and each is small. Item 1 is the one to start with.

### Do next

| #   | Do                                                                                                                                                                    | Finding    | Effort                 | Done when                                                                                                         |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 4   | Move the three `zoneOffsetMs` copies and `localDayStart` into one domain module, with characterisation tests and no behaviour change                                  | A-05       | S                      | One definition remains and the existing tests pass unchanged                                                      |
| 5   | Put the parent portal behind a service that calls `assertAllowed`, and stop exposing `pool` to `apps/web`; add lint rules against `Pg*` imports in the web app        | A-01, A-09 | M                      | `grep -rn "getRuntime().pool" apps/web/app` is empty, and the lint rule fails on a test import                    |
| 6   | Extend `migration-drops.test.ts` to catch `RENAME TO` and `RENAME COLUMN`, with the same approval marker                                                              | A-04       | S                      | The guard fails on a test migration that renames without a marker                                                 |
| 7   | Measure the row-level security helper with `EXPLAIN (ANALYZE, BUFFERS)` on a seeded 10,000-person camp, and rewrite the 20 policies only if the per-row calls show up | A-02       | S to measure, S to fix | The measurement is recorded in this folder, and the rewrite (if made) shows fewer function calls in the same plan |

### Before the first real camp

| #   | Do                                                                                                                            | Finding | Effort | Done when                                                                                                |
| --- | ----------------------------------------------------------------------------------------------------------------------------- | ------- | ------ | -------------------------------------------------------------------------------------------------------- |
| 8   | Give the migration runner a per-file way to skip the transaction, so an index can be built concurrently                       | A-04    | S      | A migration with the header builds an index with `CONCURRENTLY` in the seed-upgrade test                 |
| 9   | Build the camp clock value once per request and pass it to screens and services; domain functions take camp days and instants | A-05    | M to L | Raw `Intl.DateTimeFormat` sites outside the clock module drop from 126 to the number agreed after item 4 |

### Cheap to close

| #   | Do                                                                                                                                                                                                                                     | Source                                                              | Effort |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------ |
| 10  | Correct the three comments and docs that overstate a protection: `apps/web/app/parent/page.tsx:12-14`, `libs/db/src/tenant.ts:39` ("migration 0032"), and the S-16 row in the security audit's status table                            | Repeated theme 4                                                    | S      |
| 11  | Batch the two small N+1s with `= ANY($1::uuid[])`: `guardianPortal.ts:217` and `PgRegistrationPlaces.ts:417`                                                                                                                           | A-07                                                                | S      |
| 12  | Give `AssistantToolError` and `ProjectInviteRefusedError` a `kind` marker and check them with a function, as `docs/CODING_STANDARDS.md` section 4 requires. Next.js can load a server module twice, so `instanceof` can fail silently. | Code review of `main...HEAD` (reported, not re-read for this audit) | S      |
| 13  | Type the `where` argument of the SQL builders as a fragment that only a tagged helper can create                                                                                                                                       | A-08                                                                | S      |
| 14  | Decide what to do about S-09 (the conflict message names another account) and S-21 (the CSV export is a GET), both open since November                                                                                                 | Security audit                                                      | S      |
| 15  | Upgrade `vitest` as its own change and run CI. Run `npm audit` first, because I did not                                                                                                                                                | Security audit                                                      | S to M |

### Decide, then act

- **Error handling.** Two models (`Outcome` and thrown `HttpError`) have been open since 2026-11-18. Pick one and write it into `docs/CODING_STANDARDS.md`; items 12 and the translators follow from it.
- **Two `Role` types and two UUID definitions.** Both open since November. Rename the kanban `Role` (`layers/shared/src/kanban/types.ts:34`) and make `isUuid` and the contracts agree. Low risk, but they touch many imports.
- **Splitting `ClassRepository`.** The port has 34 methods across seven concerns. It is worth exploring, but nothing is broken today, so it belongs behind the items above. If taken, keep the enrolment rule's callback inside the enrolment port so it still runs under the class lock.

### Owner decisions

1. **Outside invitees (A-06).** Should accepting a project invite add a camp membership? ADR 0003 point 2 says an outside person can hold a login with project access and no camp role. The invite code adds a camp viewer. One of the two has to change.
2. **Who owns time.** A-05 has no owner, and it has been open three times. Name one.
3. **The error model.** One of the two, so the earlier audit's item can close.

### What not to do now

- **No read replicas, queues, caches or separate services.** Nothing I found is limited by them. The workload is many small camps, and every table is keyed by `org_id`.
- **No request-scoped transaction in place of `withOrg`.** The November audit rated it high risk because it touches row-level security, and I agree. Fix timeouts and the small N+1s first, and measure.
- **No rewrite of the migration runner.** A per-file transaction opt-out (item 8) is enough.
- **Do not trust this section's sizes over a measurement.** Items 7 and 9 should be re-estimated after their first step.
