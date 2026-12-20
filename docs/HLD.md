# High-level design: Buxa

Status: draft for review. Date: 2026-12-05, updated 2026-12-17. Companion: [BRD](BRD.md). Decisions: [adr/](adr/). Security detail: [security.md](security.md). Deployment: [deploy.md](deploy.md).

This document describes how Buxa is built at a level an engineer can use to find their way around. It names the parts, how they talk, and the rules that hold across them. It does not repeat the code. Where this document and the code disagree, the code and the migrations are right and this document needs updating.

## 1. Context

Buxa is one web application used by camp staff, plus a database and a managed sign-in service.

```mermaid
flowchart LR
  staff["Staff, admins, owners<br/>(browser, phone)"] -->|HTTPS| app["Buxa web app<br/>Next.js on Vercel"]
  app -->|SQL as the app role<br/>row-level security| db[("Postgres<br/>Supabase")]
  app -->|verify sign-in| auth["Supabase Auth"]
  migrate["Migrations<br/>(production build only)"] -->|owner role| db
```

Buxa does not store passwords. It does not yet call any payment provider or messaging service.

## 2. Principles

1. **Rules live in one place.** Business rules are pure functions in `libs/domain`, with tests. Screens and routes call them; they do not re-implement them.
2. **The database enforces tenancy.** Row-level security keeps one camp's rows from another camp. The application checks permissions too, but the database is the backstop.
3. **Permissions are data-driven.** Role keys and what each may do are defined once, in [ROLES.md](ROLES.md), and used by the code and the database.
4. **Migrations are append-only.** A migration that has been applied is never edited. Changes come as a new numbered migration.
5. **Mock data until the privacy review passes.** See [security.md](security.md), section 6.

## 3. Repository layout

npm workspaces. The folders are grouped by what they are for.

| Folder                     | Holds                                                                                                                                    |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`                 | The Next.js app: pages, route handlers for `/v1`, server actions, the browser security headers and the request proxy.                    |
| `apps/ops/cloudflare-cron` | Scheduled jobs. A Cloudflare cron trigger (hourly) calls `/api/cron/close-visits`.                                                       |
| `layers/shared`            | Types and fixtures shared by the server and the browser.                                                                                 |
| `layers/server`            | Feature folders, each with a repository interface, an in-memory adapter, a Postgres adapter, a service, and the composers the app calls. |
| `layers/middleware`        | Browser-side state providers and the board's action layer.                                                                               |
| `libs/domain`              | Pure business rules and permission tables, with unit tests.                                                                              |
| `libs/contracts`           | Zod schemas for every input and output that crosses a boundary.                                                                          |
| `libs/db`                  | Migrations, the `withOrg` connection helper, and the database tests.                                                                     |
| `scripts`                  | Seed scripts for mock data, the build step, and utilities.                                                                               |
| `docs`                     | Product, design and operational documents.                                                                                               |

## 4. Runtime components

### 4.1 Web application

- **Framework:** Next.js App Router with server components and server actions, on Vercel.
- **Pages:** server-rendered, with the signed-in camp resolved on each request.
- **API:** route handlers under `/v1`, validated with the zod contracts.
- **Browser state:** a store per screen group (for example the staff board) that loads through server actions and holds the current state while the page is open.
- **Security headers:** a strict Content-Security-Policy with a nonce per request, no framing, and HSTS. Set in `apps/web/proxy.ts` and `apps/web/config/security.ts`.

### 4.2 Service layer

Each feature in `layers/server` follows the same shape, so a new engineer can read any of them the same way:

1. **Repository interface** describes what the feature stores and reads.
2. **Adapters:** an in-memory one for tests and a Postgres one for the real database. Both run the same contract tests.
3. **Service** checks permission with `assertAllowed` against the role table, validates input, and calls the repository.
4. **Composer** wires a service into an action or route, reads the session, and turns results into a response.

### 4.3 Database

- **Engine:** PostgreSQL with row-level security on every camp table.
- **Tenant context:** `withOrg(pool, userId, orgId, fn)` starts a transaction, switches to the application role, and sets the user and camp for the policies. Every application query runs through it.
- **Security functions:** `current_org()`, `current_user_id()`, `is_member(org)`, `can_see_project(board)`, `can_edit_project(board)` and `is_board_creator(board)` are `SECURITY DEFINER`, so policies can check membership without granting broad read access to the membership table.
- **Audit:** the `audit_log` table is written by the service layer in the same transaction as the change, and only admins and owners can read it.
- **Background work:** scheduled jobs are route handlers under `/api/cron`, guarded by `CRON_SECRET`. The Cloudflare cron worker in `apps/ops/cloudflare-cron` and the Vercel cron in `apps/web/vercel.json` call only `/api/cron/close-visits`. **No scheduler in the repo calls the other two**, `/api/cron/purge-deleted-board-rows` (removes soft-deleted staff board rows, one camp at a time) and `/api/cron/release-expired-holds`. See [security.md](security.md), section 9, and [deploy.md](deploy.md).

### 4.4 Sign-in

Supabase Auth issues the session. The app verifies it on each request, then finds the signed-in person's camps. The selected camp is held in a cookie and checked against the person's memberships on every request, so a camp they no longer belong to is never used.

## 5. Data model (summary)

| Area                   | Main tables                                                                                                             | Notes                                                                                                                |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Tenancy and access     | `orgs`, `users`, `org_members`, `member_options`                                                                        | One row per camp, per login, per camp role. Per-person options per camp.                                             |
| People                 | `people`, `households`, `household_members`, `person_roles`                                                             | A person is separate from a login; a person may hold several functions.                                              |
| Memberships and badges | `memberships`, `credentials`                                                                                            | Memberships are date ranges. A badge token is looked up by its hash and also stored encrypted.                       |
| Attendance             | `check_ins`, `gate_verification_codes`, `camp_gates`, `device_tokens`                                                   | Check-in and check-out per person, with the collector recorded; gate devices.                                        |
| Sessions and classes   | `sessions`, `classes`, `class_meetings`, `session_instructors`, `enrolments`                                            | A session is the programme a camp sells. A class repeats on weekdays; a class meeting is one dated occurrence of it. |
| Placement              | `groups`, `rooms`, `assignments`                                                                                        | Groups and rooms inside a session. Each person is placed in one group and one room, as a camper or as staff.         |
| Registration and seats | `registration_forms`, `registrations`, `registration_sessions`, `seat_holds`, `session_purchases`                       | Forms and their versions, sign-ups, holds and seats. Purchases are planned for phase 8.                              |
| Communication          | `notifications`, `member_invites`, `camp_calendar_tokens`, `member_calendar_tokens`                                     | In-app notifications, invites and calendar feed tokens.                                                              |
| Waivers and reminders  | `waiver_versions`, `waiver_signatures`, `session_reminders`, `reminder_sends`                                           | Waiver versions are immutable once published. Reminders are behind a flag.                                           |
| Parent portal          | `guardian_logins`, `guardian_link_invites`                                                                              | Links a guardian's login to a person, apart from camp membership. Behind a flag.                                     |
| Assistant and agents   | `assistant_drafts`, `proposals`, `project_summaries`, `task_child_mentions`                                             | Drafts and proposals wait for a person to approve them.                                                              |
| Abuse protection       | `rate_limits`                                                                                                           | Counts requests per key for the Postgres rate limiter.                                                               |
| Staff board            | `boards`, `board_columns`, `tasks`, `subtasks`, `task_comments`, `project_members`, `project_invites`, `board_activity` | Soft delete, versions for conflict checks, member access edit or view.                                               |
| Audit                  | `audit_log`                                                                                                             | Append-only from the app's point of view.                                                                            |

Migrations are numbered in `libs/db/migrations`. The migration tests keep the list of applied migrations in order. The table list above is a summary, not the full schema: read the migrations for exact columns.

## 6. Key flows

### 6.1 Check-in

1. Staff scan a badge or search by name on a staff device.
2. The service checks permission for check-in: staff and above, or an instructor with the check-in option, for their own classes.
3. The service looks up the badge hash. An unknown or revoked code returns a neutral reply and records nothing.
4. For a known person, the service checks the membership status for today and records a visit. When a session is running that day, the check-in must name the session. An admin can override an invalid membership with a reason.
5. The on-site list updates for the camp.

### 6.2 Check-out with guardian pickup

1. Staff open a child's visit on the on-site screen.
2. The service loads the household links. A child needs an authorised collector; an adult may leave alone.
3. Staff choose the collector. The service refuses anyone not authorised for pickup, unless an admin overrides with a reason.
4. The visit closes and the attendance log records who collected the child.

### 6.3 Staff board: sharing a project

1. An admin or owner opens the Share panel on a project.
2. They add a person and set access to edit or view. Changes call a server action, which checks `tasks:manage_board`.
3. The database checks the same rule through `project_members` policies.
4. A view-only member can read the project and is refused every write by the database, whatever the screen shows.

Known gap: the screen still shows write controls to view-only members. The database refuses those writes, but the controls are not yet hidden.

### 6.4 Camp switching

The camp selector writes the chosen camp to a cookie and reloads the page. The staff board store is keyed by camp, so switching camps remounts it and loads that camp's data only.

## 7. Cross-cutting concerns

| Concern         | Approach                                                                                                                                                                               |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authorisation   | Role table in `libs/domain`, checked in services and enforced by row-level security.                                                                                                   |
| Validation      | Zod schemas at every boundary. Invalid input returns a field-level error.                                                                                                              |
| Errors          | Refusals are typed (for example `kanban-validation`). Unexpected errors are logged with a request id and return a generic message.                                                     |
| Logging         | Structured logs with request ids. Personal data is not written to logs.                                                                                                                |
| Audit           | Written in the same transaction as the change it records.                                                                                                                              |
| Time            | Camp time zone from camp settings. Date-only values are stored as days, not instants.                                                                                                  |
| Configuration   | Environment variables. Local secrets live in `apps/web/.env.local`, which is not committed.                                                                                            |
| Feature rollout | Phases are built behind exit criteria in [ROADMAP.md](ROADMAP.md). Unreleased features are off unless their flag is `1`: `PARENT_PORTAL`, `REMINDERS_ENABLED`, `ASSISTANT_CHILD_DATA`. |

## 8. Deployment and environments

- **Production and staging:** one Next.js app on Vercel, with the pages and the `/v1` API on the same address.
- **Migrations:** applied during the production build, before `next build`. A failed migration fails the build, so the previous deployment keeps serving. Preview builds do not touch the schema.
- **Local development:** Postgres in Docker (`docker-compose.yml`), with `npm run db:migrate` and the seed scripts for mock data.
- **Tests:** unit tests for domain and services; database tests against a real Postgres with row-level security enabled; end-to-end checks on a built app before a release.
- **Branches:** feature branches into the current phase branch (`PhaseN`), phase branches into `develop`, and `develop` into `main` for tagged releases. See [CONTRIBUTING.md](CONTRIBUTING.md).

## 9. Non-functional targets

| Target                              | How it is met                                                            | Status                                                       |
| ----------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------ |
| Check-in under 5 seconds on a phone | Small queries on indexed keys; one round trip for the check-in decision. | Not measured yet.                                            |
| No cross-camp reads                 | Row-level security on every camp table, tested in the database suite.    | In place.                                                    |
| Recoverable data                    | Managed point-in-time recovery.                                          | Depends on the host plan.                                    |
| Auditability                        | Audit rows written with each change.                                     | In place for the areas listed in [security.md](security.md). |
| Accessibility                       | WCAG AA contrast, keyboard use, labels.                                  | Ongoing, checked per screen.                                 |

## 10. Risks

| Risk                                                 | Effect                                       | Mitigation                                                                          |
| ---------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------------------------------------- |
| Real children's data before the privacy review       | Harm and legal exposure                      | Mock data only; the build and the docs say so.                                      |
| View-only members see write controls                 | Confusion; writes fail with errors           | Hide controls for view-only members (planned); the database already refuses writes. |
| Rules drift between the domain code and the database | A check passes in one and fails in the other | Shared contract tests run against both the in-memory and the Postgres adapters.     |
| A migration edited after it has been applied         | Environments diverge                         | Migrations are append-only; list tests fail on a gap or a missing file.             |
| Single database for all camps                        | Load from one large camp affects others      | Indexes on camp keys; watch query times before phase 4 seat counts.                 |

## 11. Open design questions

1. **Families:** guardians get their own sign-in, built in phase 6 behind `PARENT_PORTAL` (see [specs/parent-portal.md](specs/parent-portal.md)). Turning it on waits for the security and privacy reviews.
2. **Offline check-in:** the roadmap excludes it. Confirm before a camp with poor signal is onboarded.
3. **Plans and entitlements (phase 7):** where should feature flags be enforced, in the domain layer or at the database?
4. **Payments (phase 8):** which provider, and whether card data ever touches Buxa's servers (the design assumes it does not).
5. **Staff app (phase 6):** a progressive web app is the current choice. Revisit if it misses the check-in target on real phones.

## 12. Decision log

| Decision                                                                                  | Record                                                                |
| ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Stack: TypeScript, Postgres with row-level security, managed auth, Next.js route handlers | [ADR 0001](adr/0001-backend-stack.md), [ADR 0002](adr/0002-nextjs.md) |
| Access by membership, people apart from logins, explicit lifecycles                       | [ADR 0003](adr/0003-access-identity-and-lifecycles.md)                |
| Owners see every project; admins see every project; others see projects they belong to    | Migration 0013 and [ROLES.md](ROLES.md)                               |
| Project access levels edit and view                                                       | Migrations 0011 and 0012                                              |
