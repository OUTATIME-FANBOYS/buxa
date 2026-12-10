# ADR 0003: Access by membership, people apart from logins, explicit lifecycles

Status: proposed. Date: 2026-12-04.

## Context

Phase 5 moves the staff board into the database and adds projects that work like Trello boards: a project is private by default, its creator picks the members, and outside people can be members too. Phase 4 added session pricing, one enrolment per child per session, and a waitlist. Phase 6 adds a participant portal. Each of these needs rules about who can see or change what, and about which states a record can move through.

Today access is checked by camp and role, and each service calls `assertAllowed` for its operation. Row-level security (RLS) scopes data to the camp. That is not enough for per-project access, and it mixes a person with their login.

## Decision

### 1. Access is checked against membership, in the database

- A `project_members` table records who can see a project and in what role. Owners and admins see projects as the rules below say.
- One SQL function, `can_see_project(project_id)`, decides visibility. Every row-level policy for boards, columns, tasks, comments and activity calls it. Policies do not repeat the rule.
- The app layer still calls `assertAllowed` for each operation, for what a member may do (edit, move, delete). The database decides what a person can see at all. Both checks must pass; neither replaces the other.

### 2. A person is not a login

- A `person` is the identity the camp knows about. A `login` is how that person signs in. One person can have one login, and an outside member gets a login created for them when they are added to a project.
- Camp membership and project membership attach to the person, not to the login.
- This lets an outside participant hold a login with project access and no camp role, without being treated as staff.

### 3. Shared helpers for versions and positions

- Tasks, columns and boards use one versioning helper: a save names the version it last saw, and a stale version is refused with the same conflict outcome everywhere.
- Columns and tasks use one ordering helper for fractional positions, including the rebalance when a gap runs out, with ties broken by id.

### 4. Lifecycles are explicit

Each lifecycle is a named set of states with the allowed transitions written down in `libs/domain`, with tests. Transitions that are not listed are refused.

- **Enrolment:** `enrolled`, `waitlisted`, `cancelled`. A waitlisted child moves to `enrolled` only when a place frees up.
- **Soft delete:** `active`, `deleted` (restorable for 30 days), `purged`.
- **AI proposals** (phase 5, later): `proposed`, `approved`, `rejected`, `applied`. Nothing is applied without an approved state, and every transition is recorded in the audit log.

### 5. Background work, when it is needed

- Scheduled work (the 30-day purge) runs as a Vercel cron route that calls a service.
- Work triggered by an event (waitlist promotion when a place frees up) runs as a queued job. This is not built yet.

## What this does not decide

- The participant login flow. It is decided later; this ADR only requires that a person can hold a login without a camp role.
- Live push. Staff boards refresh by polling a single change marker.
- Splitting into services. The app stays one deployable unit with feature folders.

## Order of work

1. Shared versioning and ordering helpers (with the staff board integrity work).
2. `project_members` and `can_see_project`, with the project creation work and the member picker.
3. The person and login split, before the participant flow.
4. Explicit lifecycle modules as each feature arrives: enrolment first, then soft delete, then AI proposals.
5. Queued jobs, when waitlist promotion is built.

## Consequences

- Access rules live in one database function and one domain module, so a new feature cannot quietly show data to the wrong people.
- Splitting people from logins adds one table and some mapping, but it avoids a rewrite before participants arrive.
- Explicit lifecycles add a small amount of code per feature and make invalid states impossible to reach by accident.
