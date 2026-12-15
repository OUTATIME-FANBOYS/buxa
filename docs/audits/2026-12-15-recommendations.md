# Recommendations from the 2026-12-15 audit

The findings and their evidence are in [2026-12-15-architecture-and-database-audit.md](2026-12-15-architecture-and-database-audit.md). This page orders what to do, and what not to do. Each item says how to tell it is done. Nothing here has been accepted yet. The owner decides.

Effort is a rough size: **S** is under a day, **M** is a few days, **L** is more than a week.

## Do first

| #   | Do                                                                                                                                           | Finding | Effort | Done when                                                                                                                        |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------ | -------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Add `guardian_can_see_person` to the four parent-portal queries, and write the test for a login that is both staff and guardian              | A-01    | S      | The new Postgres test passes: `/parent` returns only that login's own children, and `childDetail` for another child returns null |
| 2   | Decide whether an accepted project invite should create a camp membership (see "Owner decisions"), then change the invite flow or the policy | A-06    | M      | The decision is written into ADR 0003, and a test shows an invitee cannot read `people` rows outside what the decision allows    |
| 3   | Set `statement_timeout`, `lock_timeout` and `idle_in_transaction_session_timeout` on the app pool, after checking what the host already sets | A-03    | S      | A test holds a lock on one connection and the second request fails fast with a mapped error instead of hanging                   |

Why these three: they are the only findings that touch children's data or can take the service down, and each is small. Item 1 is the one to start with.

## Do next

| #   | Do                                                                                                                                                                    | Finding    | Effort                 | Done when                                                                                                         |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 4   | Move the three `zoneOffsetMs` copies and `localDayStart` into one domain module, with characterisation tests and no behaviour change                                  | A-05       | S                      | One definition remains and the existing tests pass unchanged                                                      |
| 5   | Put the parent portal behind a service that calls `assertAllowed`, and stop exposing `pool` to `apps/web`; add lint rules against `Pg*` imports in the web app        | A-01, A-09 | M                      | `grep -rn "getRuntime().pool" apps/web/app` is empty, and the lint rule fails on a test import                    |
| 6   | Extend `migration-drops.test.ts` to catch `RENAME TO` and `RENAME COLUMN`, with the same approval marker                                                              | A-04       | S                      | The guard fails on a test migration that renames without a marker                                                 |
| 7   | Measure the row-level security helper with `EXPLAIN (ANALYZE, BUFFERS)` on a seeded 10,000-person camp, and rewrite the 20 policies only if the per-row calls show up | A-02       | S to measure, S to fix | The measurement is recorded in this folder, and the rewrite (if made) shows fewer function calls in the same plan |

## Before the first real camp

| #   | Do                                                                                                                            | Finding | Effort | Done when                                                                                                |
| --- | ----------------------------------------------------------------------------------------------------------------------------- | ------- | ------ | -------------------------------------------------------------------------------------------------------- |
| 8   | Give the migration runner a per-file way to skip the transaction, so an index can be built concurrently                       | A-04    | S      | A migration with the header builds an index with `CONCURRENTLY` in the seed-upgrade test                 |
| 9   | Build the camp clock value once per request and pass it to screens and services; domain functions take camp days and instants | A-05    | M to L | Raw `Intl.DateTimeFormat` sites outside the clock module drop from 126 to the number agreed after item 4 |

## Cheap to close

| #   | Do                                                                                                                                                                                                                                     | Source                                                              | Effort |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------ |
| 10  | Correct the three comments and docs that overstate a protection: `apps/web/app/parent/page.tsx:12-14`, `libs/db/src/tenant.ts:39` ("migration 0032"), and the S-16 row in the security audit's status table                            | Repeated theme 4                                                    | S      |
| 11  | Batch the two small N+1s with `= ANY($1::uuid[])`: `guardianPortal.ts:217` and `PgRegistrationPlaces.ts:417`                                                                                                                           | A-07                                                                | S      |
| 12  | Give `AssistantToolError` and `ProjectInviteRefusedError` a `kind` marker and check them with a function, as `docs/CODING_STANDARDS.md` section 4 requires. Next.js can load a server module twice, so `instanceof` can fail silently. | Code review of `main...HEAD` (reported, not re-read for this audit) | S      |
| 13  | Type the `where` argument of the SQL builders as a fragment that only a tagged helper can create                                                                                                                                       | A-08                                                                | S      |
| 14  | Decide what to do about S-09 (the conflict message names another account) and S-21 (the CSV export is a GET), both open since November                                                                                                 | Security audit                                                      | S      |
| 15  | Upgrade `vitest` as its own change and run CI. Run `npm audit` first, because I did not                                                                                                                                                | Security audit                                                      | S to M |

## Decide, then act

- **Error handling.** Two models (`Outcome` and thrown `HttpError`) have been open since 2026-11-18. Pick one and write it into `docs/CODING_STANDARDS.md`; items 12 and the translators follow from it.
- **Two `Role` types and two UUID definitions.** Both open since November. Rename the kanban `Role` (`layers/shared/src/kanban/types.ts:34`) and make `isUuid` and the contracts agree. Low risk, but they touch many imports.
- **Splitting `ClassRepository`.** The port has 34 methods across seven concerns. It is worth exploring, but nothing is broken today, so it belongs behind the items above. If taken, keep the enrolment rule's callback inside the enrolment port so it still runs under the class lock.

## Owner decisions

1. **Outside invitees (A-06).** Should accepting a project invite add a camp membership? ADR 0003 point 2 says an outside person can hold a login with project access and no camp role. The invite code adds a camp viewer. One of the two has to change.
2. **Who owns time.** A-05 has no owner, and it has been open three times. Name one.
3. **The error model.** One of the two, so the earlier audit's item can close.

## What not to do now

- **No read replicas, queues, caches or separate services.** Nothing I found is limited by them. The workload is many small camps, and every table is keyed by `org_id`.
- **No request-scoped transaction in place of `withOrg`.** The November audit rated it high risk because it touches row-level security, and I agree. Fix timeouts and the small N+1s first, and measure.
- **No rewrite of the migration runner.** A per-file transaction opt-out (item 8) is enough.
- **Do not trust this page's sizes over a measurement.** Items 7 and 9 should be re-estimated after their first step.
