# High-level design: Buxa

Status: draft for review. Date: 2026-12-05, updated 2026-12-23 (through phase 6). Companion: [BRD](BRD.md). Decisions: [adr/](adr/). Security detail: [security.md](security.md). Deployment: [deploy.md](deploy.md).

This document describes how Buxa is built at a level an engineer can use to find their way around. It names the parts, how they talk, and the rules that hold across them. It does not repeat the code. Where this document and the code disagree, the code and the migrations are right and this document needs updating.

## 1. Context

Buxa is one web application used by camp staff, teachers and families, plus a database, a managed sign-in service and, for Ask Buxa, a model reached through the Vercel AI Gateway.

```mermaid
flowchart LR
  staff["Staff, teachers, families<br/>(browser, phone)"] -->|HTTPS| app["Buxa web app<br/>Next.js on Vercel"]
  app -->|SQL as the app role<br/>row-level security| db[("Postgres<br/>Supabase")]
  app -->|verify sign-in| auth["Supabase Auth"]
  app -->|masked questions and results<br/>only with a gateway key| gateway["Vercel AI Gateway<br/>model"]
  migrate["Migrations<br/>(production and develop builds)"] -->|owner role| db
```

[![Buxa system overview, preview](architecture/system-overview.png)](architecture/system-overview.html)

Buxa does not store passwords. It does not yet call any payment provider. Email delivery for invites and family check-in codes is not configured.

## 2. Principles

1. **Rules live in one place.** Business rules are pure functions in `libs/domain`, with tests. Screens and routes call them; they do not re-implement them.
2. **The database enforces tenancy.** Row-level security keeps one camp's rows from another camp. The application checks permissions too, but the database is the backstop.
3. **Permissions are data-driven.** Role keys and what each may do are defined once, in [ROLES.md](ROLES.md), and used by the code and the database.
4. **Migrations are append-only.** A migration that has been applied is never edited. Changes come as a new numbered migration. At v0.6.0 the history was squashed once into `0001_baseline.sql` (see [deploy.md](deploy.md)).
5. **Mock data until the privacy review passes.** See [security.md](security.md), section 6.

## 3. Repository layout

npm workspaces. The folders are grouped by what they are for.

| Folder                     | Holds                                                                                                                                    |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`                 | The Next.js app: pages, route handlers for `/v1`, server actions, the browser security headers and the request proxy.                    |
| `apps/ops/cloudflare-cron` | Scheduled jobs. A Cloudflare cron trigger (hourly) calls `/api/cron/close-visits`.                                                       |
| `layers/shared`            | Pure helpers and view rules shared by the server and the browser.                                                                        |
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
- **Browser state:** the staff board has a store that loads through server actions, holds the current state while the page is open and polls the open board for changes.
- **Security headers:** a strict Content-Security-Policy with a nonce per request, no framing, and HSTS. Set in `apps/web/proxy.ts` and `apps/web/config/security.ts`.

### 4.2 Service layer

Each feature in `layers/server` follows the same shape, so a new engineer can read any of them the same way:

1. **Repository interface** describes what the feature stores and reads.
2. **Adapters:** a Postgres one for the real database and, for many features, an in-memory one for tests.
3. **Service** checks permission with `assertAllowed` against the role table, validates input, and calls the repository.
4. **Composer** wires a service into an action or route, reads the session, and turns results into a response.

### 4.3 Database

- **Engine:** PostgreSQL with row-level security on every camp table.
- **Tenant context:** `withOrg(pool, userId, orgId, fn)` starts a transaction, switches to the application role, and sets the user and camp for the policies. Every application query runs through it.
- **Security functions:** `current_org()`, `current_user_id()`, `is_member(org)`, `can_see_project(project)`, `can_edit_project(project)` and `is_project_creator(project)` are `SECURITY DEFINER`, so policies can check membership without granting broad read access to the membership table.
- **Audit:** the `audit_log` table is written by the service layer in the same transaction as the change, and only admins and owners can read it.
- **Background work:** scheduled jobs are route handlers under `/api/cron`, guarded by `CRON_SECRET`. The Cloudflare cron worker in `apps/ops/cloudflare-cron` (hourly) and the Vercel cron in `apps/web/vercel.json` (daily) call only `/api/cron/close-visits`. The assistant's retention job runs inside the database through `pg_cron`. **No scheduler in the repo calls the other two**, `/api/cron/purge-deleted-board-rows` (removes soft-deleted staff board rows, one camp at a time) and `/api/cron/release-expired-holds`. See [security.md](security.md), section 9, and [deploy.md](deploy.md).

### 4.4 Sign-in

Supabase Auth issues the session. The app verifies it on each request, then finds the signed-in person's camps. The selected camp is held in a cookie and checked against the person's memberships on every request, so a camp they no longer belong to is never used.

### 4.5 Portals

One login, one home per portal: camp, teacher (`/camp/portal`) and family (`/parent`). `libs/domain/src/homes/` decides where a person lands. A portal never grants access: every page still checks permissions. The family portal needs `PARENT_PORTAL=1`, the teacher portal `BUXA_INSTRUCTOR_PORTAL=on`. A volunteer home is reserved and not built.

### 4.6 Assistant (Ask Buxa)

`layers/server/src/assistant/`. The model sits behind an interface and has no way to write: its tools have no execute step, and the service decides what runs. A change becomes a stored draft that expires after 30 minutes and is applied only by the person's button, through the same services as the screens. Names of campers, guardians, household members and emergency contacts, and email addresses and phone numbers, are removed before anything is sent. Switches exist for the camp (owner only), for roles and per area; changing existing records is off until switched on. Reads, proposals, applies and refusals are written to the audit log. Details and known gaps: [assistant-privacy.md](assistant-privacy.md).

## 5. Data model (summary)

| Area                   | Main tables                                                                                                                   | Notes                                                                                                                          |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Tenancy and access     | `orgs`, `users`, `org_members`, `member_options`                                                                              | One row per camp, per login, per camp role. Per-person options per camp.                                                       |
| People                 | `people`, `households`, `household_members`, `person_roles`                                                                   | A person is separate from a login; a person may hold several functions.                                                        |
| Memberships and badges | `memberships`, `credentials`                                                                                                  | Memberships are date ranges. A badge token is looked up by its hash and also stored encrypted.                                 |
| Attendance             | `check_ins`, `gate_verification_codes`, `camp_gates`, `device_tokens`                                                         | Check-in and check-out per person, with the collector recorded; gate devices.                                                  |
| Sessions and classes   | `sessions`, `classes`, `class_days`, `class_day_instructors`, `class_day_participants`, `class_day_attendance`, `enrolments`  | A session is the programme a camp sells. A class repeats on weekdays; a class day is one date and time of it.                  |
| Placement              | `groups`, `rooms`, `assignments`                                                                                              | Groups and rooms inside a session. Each person is placed in one group and one room, as a camper or as staff.                   |
| Registration and seats | `registration_forms`, `registrations`, `registration_sessions`, `seat_holds`, `session_purchases`                             | Forms and their versions, sign-ups, holds and seats. Purchases are planned for phase 8.                                        |
| Communication          | `notifications`, `camp_messages`, `member_invites`, `camp_calendar_tokens`, `member_calendar_tokens`                          | In-app notifications, camp messages (table only: no app code uses it), invites and calendar feed tokens.                       |
| Waivers and reminders  | `waiver_versions`, `waiver_signatures`, `session_reminders`, `reminder_sends`                                                 | Waiver versions are immutable once published. Server code only: no screens, and nothing runs reminders.                        |
| Parent portal          | `guardian_logins`, `guardian_link_invites`                                                                                    | Links a guardian's login to a person, apart from camp membership. Nothing creates a link yet.                                  |
| Assistant and agents   | `assistant_drafts`, `assistant_chats`, `assistant_messages`, `proposals`, `project_summaries`, `task_child_mentions`          | Drafts wait for a person. `proposals` has no screen yet.                                                                       |
| Abuse protection       | `rate_limits`                                                                                                                 | Counts requests per key for the Postgres rate limiter.                                                                         |
| Staff board            | `projects`, `project_columns`, `tasks`, `subtasks`, `task_comments`, `project_members`, `project_invites`, `project_activity` | Soft delete, versions for conflict checks, member access edit or view. `project_invites` is a table only: no app code uses it. |
| Audit                  | `audit_log`                                                                                                                   | Append-only from the app's point of view.                                                                                      |

The schema is `libs/db/migrations/0001_baseline.sql` plus any later numbered files. The table list above is a summary, not the full schema.

**Kept, but unused.** No app code reads or writes `camp_messages`, `camp_message_reads`, `project_invites`, `camp_calendar_tokens` or `member_calendar_tokens`. They are kept for planned features. Database policies and functions still refer to some of them (for example, removing a team member clears their rows), so they are not dead to the database. Calendar feeds use `calendar_tokens`.

Every table and column is drawn in six diagrams, one per area:

| Area                             | Diagram                                         | Preview                                       |
| -------------------------------- | ----------------------------------------------- | --------------------------------------------- |
| Camps and people                 | [HTML](architecture/database-people.html)       | [PNG](architecture/database-people.png)       |
| Memberships and attendance       | [HTML](architecture/database-attendance.html)   | [PNG](architecture/database-attendance.png)   |
| Sessions, classes and placement  | [HTML](architecture/database-sessions.html)     | [PNG](architecture/database-sessions.png)     |
| Registration, seats and waivers  | [HTML](architecture/database-registration.html) | [PNG](architecture/database-registration.png) |
| Staff board                      | [HTML](architecture/database-board.html)        | [PNG](architecture/database-board.png)        |
| Assistant, messages and platform | [HTML](architecture/database-platform.html)     | [PNG](architecture/database-platform.png)     |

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

The screen hides write controls for view-only members (`canEditProject`); the database refuses their writes either way.

### 6.4 Camp switching

The camp selector writes the chosen camp to a cookie and reloads the page. The staff board store is keyed by camp, so switching camps remounts it and loads that camp's data only.

### 6.5 Ask Buxa: propose, then apply

[![Ask Buxa, the model proposes and a person applies, preview](architecture/ask-buxa-sequence.png)](architecture/ask-buxa-sequence.html)

The service reads the camp's switches and the person's access, masks names and contact details, and sends the model only the tools that person may use. Reads run as that person and are audited. A change is saved as a draft and nothing else; the Apply or Create button checks access again, claims the draft once and writes through the normal services.

### 6.6 Family portal access

[![Family portal access, preview](architecture/family-access.png)](architecture/family-access.html)

A guardian opens a one-time link and signs in; a database function records the link between the login and the guardian's person. After that, row-level security (`guardian_can_see_person`) returns only the children of households where that person is a guardian. No screen or service creates these links yet, so today they exist only where someone inserts them into the database.

## 7. Cross-cutting concerns

| Concern         | Approach                                                                                                                                                                                                                                                                               |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authorisation   | Role table in `libs/domain`, checked in services and enforced by row-level security.                                                                                                                                                                                                   |
| Validation      | Zod schemas at every boundary. Invalid input returns a field-level error.                                                                                                                                                                                                              |
| Errors          | Refusals are typed (for example `kanban-validation`). Unexpected errors are logged with a request id and return a generic message.                                                                                                                                                     |
| Logging         | Structured logs with request ids. Personal data is not written to logs.                                                                                                                                                                                                                |
| Audit           | Written in the same transaction as the change it records.                                                                                                                                                                                                                              |
| Time            | Camp time zone from camp settings. Date-only values are stored as days, not instants.                                                                                                                                                                                                  |
| Configuration   | Environment variables. Local secrets live in `apps/web/.env.local`, which is not committed.                                                                                                                                                                                            |
| Feature rollout | Phases are built behind exit criteria in [ROADMAP.md](ROADMAP.md). Flags, off by default: `PARENT_PORTAL=1`, `BUXA_INSTRUCTOR_PORTAL=on`. Ask Buxa has camp switches and needs `AI_GATEWAY_API_KEY`. `REMINDERS_ENABLED` and `ASSISTANT_CHILD_DATA` are read but change nothing today. |

## 8. Deployment and environments

- **Production and staging:** one Next.js app on Vercel, with the pages and the `/v1` API on the same address.
- **Migrations:** applied during the production build and the `develop` preview build, before `next build`. A failed migration fails the build, so the previous deployment keeps serving. Pull-request previews do not touch the schema.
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

| Risk                                                 | Effect                                       | Mitigation                                                                       |
| ---------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------- |
| Real children's data before the privacy review       | Harm and legal exposure                      | Mock data only; the build and the docs say so.                                   |
| Model receives a child's details                     | Privacy harm                                 | Names and contact details masked; known gaps are listed in assistant-privacy.md. |
| Rules drift between the domain code and the database | A check passes in one and fails in the other | Shared contract tests run against both the in-memory and the Postgres adapters.  |
| A migration edited after it has been applied         | Environments diverge                         | Migrations are append-only; list tests fail on a gap or a missing file.          |
| Single database for all camps                        | Load from one large camp affects others      | Indexes on camp keys; watch query times before phase 4 seat counts.              |

## 11. Open design questions

1. **Families:** the family portal was built in phase 6 behind `PARENT_PORTAL` (see [specs/parent-portal.md](specs/parent-portal.md)). Turning it on waits for the security and privacy reviews, and for a way to send a family its link.
2. **Offline check-in:** the roadmap excludes it. Confirm before a camp with poor signal is onboarded.
3. **Plans and entitlements (phase 7):** where should feature flags be enforced, in the domain layer or at the database?
4. **Payments (phase 8):** which provider, and whether card data ever touches Buxa's servers (the design assumes it does not).
5. **Staff app:** a progressive web app is the current choice. Revisit if it misses the check-in target on real phones.

## 12. Decision log

| Decision                                                                                  | Record                                                                |
| ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Stack: TypeScript, Postgres with row-level security, managed auth, Next.js route handlers | [ADR 0001](adr/0001-backend-stack.md), [ADR 0002](adr/0002-nextjs.md) |
| Access by membership, people apart from logins, explicit lifecycles                       | [ADR 0003](adr/0003-access-identity-and-lifecycles.md)                |
| Owners see every project; admins see every project; others see projects they belong to    | [ROLES.md](ROLES.md)                                                  |
| Project access levels edit and view                                                       | [ROLES.md](ROLES.md)                                                  |
| The assistant proposes; a person applies                                                  | [assistant-privacy.md](assistant-privacy.md)                          |
