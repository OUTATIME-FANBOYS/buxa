# Buxa

Camp and membership management: people and households, memberships, check-in and check-out, sessions and classes with enrolment, registration, a staff task board, a family portal, a teacher portal and an assistant, Ask Buxa. Online payments, plans, waivers and reminders are not available yet (see the roadmap).
Built phase by phase; see `docs/ROADMAP.md`. The repository is public, so it holds **mock data only**. Real children's data waits for the open items in `docs/security.md` (section 6).

**Stack:** Next.js (App Router) · TypeScript · Postgres with row-level security · Supabase sign-in. See `docs/adr/`.

## What is built

- **Home**, `/camp`: what a person sees depends on their portal (camp admin or teacher). With no camp yet, it shows the set-up form first. A person who qualifies for more than one portal switches in the account menu.
- **People and households**, `/camp/people`: add and edit people, their roles and households (guardians, pickup permission), and archive a person.
- **Memberships and badges**: a membership is a date range. Its status (not started, valid, expired or revoked) is computed from the dates. A badge is stored as a hash and an encrypted copy, so it can be shown again; reissuing it revokes the old one.
- **Check-in, on site and check-out**, `/camp/check-in` and `/camp/on-site`: scan a badge or search by name. Families can also check in with a code sent to their email (`/gate/<link>`); email delivery is not configured yet. See the flows below.
- **Attendance log**, `/camp/attendance`: filters and CSV export.
- **Sessions and classes**, `/camp/sessions`: sessions with a date range, and the classes in each one with a time range, an age range, a camp size, a location and instructors. Groups, rooms and placement per session, CSV import with a preview, and public session pages. See `docs/phases/02-events-calendar.md` and `docs/phases/04-seats-rosters.md`.
- **Registration**, `/camp/registration`: forms with custom questions and documents, sign-ups, seat holds, waitlists and confirmation. No money is taken.
- **Family portal**, `/parent`: a guardian's children, their schedule, attendance, badges and the guardian's own contact details. Off unless `PARENT_PORTAL=1`. No screen creates a family's sign-in link yet. See `docs/specs/parent-portal.md`.
- **Teacher portal**, `/camp/portal`: a teacher's sessions and class rosters (names and ages). Off unless `BUXA_INSTRUCTOR_PORTAL=on`; off, a teacher uses My classes.
- **Ask Buxa**, `/assistant` and a side panel: answers questions about the camp and proposes changes that a person applies with a button. Camp settings switch it on or off, by role and by area. It needs a model key; without one it says no model is connected. See `docs/assistant-privacy.md`.
- **Camp settings**, `/camp/settings`: the camp's name, time zone and clock format, seat-hold length and Ask Buxa.
- **Team access**, `/camp/members`: members, their access level and teacher options. Teachers can be invited from Add person. Removing a member is not built yet.
- **Staff task board**: My tasks, Projects, Boards and Calendar in the sidebar, and Stats for admins. See "The staff task board" below.
- **Help**, `/camp/help`, from the top bar: how to export and import, in plain words.

Who may do what is in `docs/auth.md` (roles and permissions).

## Flows

The diagrams below were made with [Archify](https://github.com/tt-a1i/archify) from the source code. They use mock data only and show how the app works, not who is in it.

Each preview links to the interactive diagram, which you can explore in the browser. The standalone HTML files are in `docs/architecture/` if you want to download them.

### Check-in

[![Check-in flow, preview](docs/architecture/checkin-flow.png)](https://htmlpreview.github.io/?https://github.com/OUTATIME-FANBOYS/buxa/blob/develop/docs/architecture/checkin-flow.html)

[Open the interactive diagram](https://htmlpreview.github.io/?https://github.com/OUTATIME-FANBOYS/buxa/blob/develop/docs/architecture/checkin-flow.html)

Staff scan a badge on a staff device. The check-in service checks the staff member's permission, then resolves the person: an unknown or revoked code gets a neutral reply and nothing is recorded. A known person is checked against their membership for the camp's local day. If it is not valid, only an admin can override it, and only with a reason. A valid check-in records one open visit per person and adds them to the on-site list, in the same transaction as the audit entry.

### Membership lifecycle

[![Membership lifecycle, preview](docs/architecture/membership-lifecycle.png)](https://htmlpreview.github.io/?https://github.com/OUTATIME-FANBOYS/buxa/blob/develop/docs/architecture/membership-lifecycle.html)

[Open the interactive diagram](https://htmlpreview.github.io/?https://github.com/OUTATIME-FANBOYS/buxa/blob/develop/docs/architecture/membership-lifecycle.html)

A person starts with no membership. Adding a membership that starts today makes it valid straight away, so the person can check in. A membership that starts later waits as not started until its start date arrives. When the end date passes, a valid membership expires, and a new membership makes the person valid again. An admin can revoke a membership at any time; revoked is a terminal state with the reason recorded.

### Check-out with guardian pickup

[![Check-out with guardian pickup, preview](docs/architecture/checkout-sequence.png)](https://htmlpreview.github.io/?https://github.com/OUTATIME-FANBOYS/buxa/blob/develop/docs/architecture/checkout-sequence.html)

[Open the interactive diagram](https://htmlpreview.github.io/?https://github.com/OUTATIME-FANBOYS/buxa/blob/develop/docs/architecture/checkout-sequence.html)

Staff check a child out from the on-site screen. The attendance service loads the open visit and its households. Adults can leave without a collector, but a child needs one, so staff choose who collects. The check-out then goes through again with that collector, which must be a guardian allowed to pick up. The service closes the visit only if it is still open, writes the check-out to the audit log in the same transaction, and removes the child from the on-site list. If the visit was already closed, nothing changes.

### Pickup authorisation

[![Pickup authorisation, preview](docs/architecture/pickup-authorisation.png)](https://htmlpreview.github.io/?https://github.com/OUTATIME-FANBOYS/buxa/blob/develop/docs/architecture/pickup-authorisation.html)

[Open the interactive diagram](https://htmlpreview.github.io/?https://github.com/OUTATIME-FANBOYS/buxa/blob/develop/docs/architecture/pickup-authorisation.html)

An admin sets or clears the pickup flag on a household link. The service checks `people:update` first, then `people:authorise_pickup` (admin and owner) whenever the flag is set or cleared, so anyone else is refused and nothing is written. A pickup flag also needs the guardian flag. The link and its audit entry are saved together. Check-out reads that link later and accepts only a guardian with the pickup flag set.

### Ask Buxa and the family portal

Two more flows are drawn in `docs/HLD.md`, section 6: how Ask Buxa proposes and a person applies, and how a guardian is linked and reads a child.

If a diagram disagrees with the code, the code wins. Fix the diagram in the same PR as the change, and re-export its PNG (see `docs/CONTRIBUTING.md`).

## Run it locally

Use Node 22, as CI does.

```bash
npm install
docker compose up -d db                       # Postgres on 127.0.0.1:5433
cp apps/web/.env.example apps/web/.env.local  # then fill in the two public Supabase values; DATABASE_URL is already set for the local database
npm run db:migrate
npm run seed:mock                             # optional: the fictional Camp Birchwood (see docs/seed.md)
npm run dev                                   # http://localhost:5173  (the web app and the API are one Next.js app)
```

`npm run typecheck`, `npm run lint`, `npm test` (database tests need `DATABASE_URL`), `npm run build`, `npm start`. The first request to each page in dev mode compiles it, so give a fresh start a moment.

## Layout

```
apps/web                 Next.js app: app/ (routes only), actions/ (server action wrappers), components/ (elements, components, views), config/, styles/, proxy.ts
apps/ops/cloudflare-cron Cloudflare Worker that calls the close-visits cron route hourly (its own package and lockfile)
layers/server           the backend: feature services and repositories, the assistant, auth, sessions, rate limiting, composers (server-only)
layers/shared           pure helpers (dates, CSV, routes, attendance and class state, QR rendering) and the staff board's view rules
layers/middleware       client-side hooks and providers
libs/domain             pure rules: roles, permissions, classes, people rules, slugs, ids
libs/db                 migrations, transactions, tenant isolation, database connection and TLS settings
libs/contracts          zod shapes shared by the server and the web app
docs/                   roadmap, ADRs, auth, deploy, security, seed data, phase specs, architecture diagrams, audit
```

Rules for the code are in `docs/CODING_STANDARDS.md`; how to contribute is in `docs/CONTRIBUTING.md`.

## The staff task board

The staff board is the Work group in the sidebar: My tasks, Projects, Boards and Calendar, with Stats for admins. Its data is in the database, per camp, under row-level security; projects are shared with members as edit or view. The browser keeps only UI choices. Sample boards come from `npm run seed:boards` (see `docs/seed.md`). The old address `/kanban` redirects to `/camp`.
