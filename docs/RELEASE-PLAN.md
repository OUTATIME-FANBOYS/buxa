# Release plan: MVP, 1.0 and after

Status: **proposal for owner decision.** Date: 2026-12-06; the "Where we are" table was updated on 2026-12-23. The rest is as proposed. Covers what is left in phases 5 to 8 and in `docs/postrelease/01-scheduling.md`, and sorts each item into a release. The phase specs are unchanged; once this is agreed, they and `docs/ROADMAP.md` get updated to match.

## 1. Definitions

- **MVP (pilot):** the smallest product that runs one real camp's season end to end: people, families, memberships, check-in and check-out, sessions and classes, registration, and staff work on the board. Run by staff on the production build. Real children's data is **not** held yet: the pilot runs on mock data, or on real data only once the go-live gate below is passed.
- **1.0:** the first release we can give to camps as a product, with real children's data. It is the MVP plus the go-live gate (`docs/phases/08-payments-go-live.md`, part B). Nothing in 1.0 is "we'll fix it after launch" for children's data.
- **1.x:** planned after 1.0, in order of what camps ask for.

The rule that decides most calls: **real children's data goes live only when the go-live gate is passed.** So anything that would add a new kind of child data (portal accounts, photos, messages, payments) waits until the gate covers it.

## 2. Where we are

| Area                                                                      | State                                                                                                                 |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Phase 0 (foundation), phase 1 (people, memberships, check-in, attendance) | Built. Owner acceptance pending (phone timing, install, walkthrough).                                                 |
| Phase 2 (sessions, classes)                                               | Built, with open items.                                                                                               |
| Phase 3 (registration)                                                    | Built: forms, documents, sign-ups, holds, waitlist, confirmation, price shown. No payments.                           |
| Phase 4 (seats, rosters)                                                  | Built in parts; its exit tests have not been run on the latest work.                                                  |
| Phase 5 (staff board)                                                     | Built: tasks in the database, project sharing, owners see every project.                                              |
| Phase 6 (portals and AI assistant demo)                                   | Released in v0.6.0: family and teacher portals (both off by default) and Ask Buxa. Waivers and reminders moved to 7.  |
| Phase 7 (plans, licences, and phase 6 carry-over)                         | Carry-over built (waivers, reminders, team access). Plans and licences: spec only. No licence file in the repository. |
| Phase 8 (payments, go-live)                                               | Spec only.                                                                                                            |
| Post-release (scheduling)                                                 | Spec only.                                                                                                            |

## 3. What must be true before 1.0

These come from earlier phases and gate everything below. They are not new work, but they are not done.

1. **Owner acceptance pass** (`docs/phases/owner-acceptance.md`): 5-second check-in on a real iPhone and Android, install and sign-in from a phone, and the signed-in walkthrough.
2. **Phase 4 exit tests run in CI** on the release branch.
3. **Family check-in by email** (issue #408): it needs email delivery, which is not configured. Without it, families cannot check in with a code. This is in the MVP.
4. **Licence decision** for the code. The repository is public and has no LICENSE file, so it is all rights reserved by default. Decide before the code is shared with a camp.

## 4. Item-by-item decisions

Key: **1.0** = required for 1.0 (and so for the pilot's real data). **MVP** = needed to run the pilot, but the pilot may run on mock data until 1.0. **1.x** = after 1.0. **Cut** = not planned.

### Phase 5: staff board

| Item                                                                                                                                                     | Release | Why                                                                                                                                                                                                        |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tasks, boards and projects in the database, per camp, with row-level security                                                                            | Done    | Shipped.                                                                                                                                                                                                   |
| Project sharing (edit or view), owners see every project                                                                                                 | Done    | Shipped.                                                                                                                                                                                                   |
| Hide write controls for view-only members on the board                                                                                                   | **MVP** | The database already refuses their writes. The gap is confusion, not a leak. Small.                                                                                                                        |
| Background refresh when the board changes                                                                                                                | **MVP** | Needed for two staff editing at once. The server side exists; the screen does not call it yet.                                                                                                             |
| Exit tests: viewer cannot create or move a task, only admins delete a project                                                                            | **MVP** | Required by the phase spec. Confirm or write them.                                                                                                                                                         |
| Browser check of the share panel and camp switch                                                                                                         | **MVP** | Cheap; it has not been done.                                                                                                                                                                               |
| Attachments in object storage                                                                                                                            | **1.x** | Not needed for staff operations. Uploads can hold personal details, so they wait for the privacy review.                                                                                                   |
| AI agents with proposals: triage (project tasks), session drafter and clash checker (sessions and classes). Mockup: `docs/mockups/ai-agents/index.html`. | **MVP** | Owner decision D4: in the MVP. Agents only propose; a person approves; every step is audited. The chat assistant described in the phase 5 spec is replaced by this model (see `docs/agents/AI-AGENTS.md`). |
| Proposal lifecycle and audit trail                                                                                                                       | **MVP** | Needed by every agent above.                                                                                                                                                                               |
| Tasks linked to a session or camper                                                                                                                      | **Cut** | Adds a privacy question for little staff value. Revisit with the assistant.                                                                                                                                |

### Phase 6: comms, portals, waivers, reports

> Scope change, 21 December 2026: Phase 6 ships the portals and the AI assistant demo (epic #623). The waivers and scheduled reminders rows below, and the remaining team-access work, move to Phase 7 (epics #610, #611, #612).

| Item                                                                              | Release                                                        | Why                                                                                                                                                                                       |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Email delivery through a provider (transactional only: codes, confirmations)      | **MVP**                                                        | Needed for check-in codes (section 3, item 3). Stores provider id and status only.                                                                                                        |
| Scheduled reminders to families                                                   | **1.x**                                                        | Camps can send "what to bring" by hand for the pilot. Needs the idempotent job and a privacy review of who receives what.                                                                 |
| Waivers (versioned, signed, immutable)                                            | **1.0** (if the pilot camp requires them)                      | Many camps need signed waivers. Legal weight matters, so the versioning rule is non-negotiable. Owner to confirm the pilot needs them.                                                    |
| Staff reports: enrolment by session, attendance by day, capacity by class, as CSV | **MVP** for the three reports the pilot uses; the rest **1.x** | Attendance export already exists. Start with what the pilot needs, not the list in the spec.                                                                                              |
| Session price shown on registration                                               | **MVP**                                                        | Families need to see the price. Shows the price only; nothing is charged in the MVP.                                                                                                      |
| Staff mobile app (installable PWA, check-in on a phone)                           | **MVP**                                                        | Check-in is the core promise, and the 5-second target is measured on phones. The manifest exists.                                                                                         |
| Parent portal (own children, waivers, contact details)                            | **1.x**                                                        | Largest item in phase 6. It is a new access path to children's data, so it needs the full security review and the access log first. Revisit if families ask for it before the pilot ends. |
| Instructor portal (own rosters, names and ages only)                              | **1.x**                                                        | Same reason as the parent portal. Useful after the portal's access model is proven.                                                                                                       |
| Two-way messaging, SMS, push notifications, photo sharing                         | **Cut** from 1.x for now                                       | Each brings new child data and channels. Reconsider after 1.0 based on demand.                                                                                                            |

### Phase 7: licensing and plans

| Item                                                | Release            | Why                                                                                          |
| --------------------------------------------------- | ------------------ | -------------------------------------------------------------------------------------------- |
| Licence decision for the code                       | **1.0** (decision) | Before the code goes to a camp. Owner decision, not engineering.                             |
| Plans, entitlements, locks, trials, limits          | **1.x**            | The pilot is free and set up by us. Locks matter when we charge, so they come with payments. |
| Manual plan assignment by our staff, with audit log | **1.0** (minimal)  | Lets us record which camps are on which terms before self-service exists. Small.             |
| Self-service plans and feature locks                | **1.x**            | Only useful once there are plans to choose between.                                          |
| Self-hosted licence keys                            | **Cut**            | Out of scope in the spec and not needed for hosted camps.                                    |

### Phase 8: payments and go-live

| Item                                                                                                                                                                                                                                                                                                                | Release                          | Why                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Part A: online payments through Stripe Connect, refunds, reconciliation                                                                                                                                                                                                                                             | **1.x**                          | Camps can take payment outside Buxa for the pilot. Owner to confirm this is acceptable (decision D1).    |
| Part B, items the pilot needs with real children's data: privacy review, retention periods, access logging for people, attendance and portal records, rate limits on the scanner and API, backups with a tested restore, separate production project and environment, error and security monitoring, secrets review | **1.0**                          | Real children's data cannot be held without them.                                                        |
| Part B: two-factor sign-in for staff and admins                                                                                                                                                                                                                                                                     | **1.0**                          | Admins and owners see children's records and the audit log.                                              |
| Part B: every critical and high finding of the 2026 audit fixed or accepted                                                                                                                                                                                                                                         | **1.0**                          | The audit exists; the list must be closed.                                                               |
| Part B: external penetration test                                                                                                                                                                                                                                                                                   | **1.0** (before general release) | Expected before real children's data at scale. Decision D2 covers whether the pilot can start before it. |

### Post-release: scheduling

| Item                                                          | Release                                 | Why                                                                              |
| ------------------------------------------------------------- | --------------------------------------- | -------------------------------------------------------------------------------- |
| Conflict detection for staff and rooms                        | **1.x**                                 | Not needed to run one camp; staff can see clashes by hand. First item after 1.0. |
| Automatic scheduling, rota optimisation, payroll, shift swaps | **Cut**                                 | Out of scope in the spec.                                                        |
| Equipment inventory                                           | **1.x** (simple list), full model later | Start as a list when conflict detection lands.                                   |

### Leftovers from phase 4 (the post-release doc's list)

| Item                                                           | Release                         | Why                                                          |
| -------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------------ |
| Family check-in by email and one QR per family                 | **MVP**                         | Core to check-in. See section 3.                             |
| Checking a season pass or membership at the gate               | **MVP**                         | Core to check-in.                                            |
| A screen for gate events (currently audit log only)            | **MVP**                         | Staff need to see what the gate did.                         |
| Enrol per series with a day list; series as its own page       | **1.x**                         | Works today per anchor day. Improves UX; not blocking.       |
| Camp-wide holds screen                                         | **Decide**                      | Built, then removed. Bring back only if the pilot needs it.  |
| Ratio rules by session type; group carry-over between sessions | **Decide**                      | Open review questions; need the pilot's answers.             |
| Capacity-rule clean-up and report derivations                  | **1.0** (tech debt, test-first) | Affects capacity numbers the pilot will read. Keep it small. |
| Phase 4 document paths and "merged into develop" wording       | **MVP**                         | Documentation only.                                          |

## 5. Decisions the owner must make

- **D1. Online payments for the pilot.** Can the pilot camp take payment outside Buxa for the first season? If no, phase 8 part A moves into 1.0 and the release date moves with it.
- **D2. Penetration test before the pilot, or before general release?** Recommend: before any real children's data. If the pilot runs on mock data only until then, the pilot can start earlier.
- **D3. Waivers for the pilot.** Does the pilot camp require signed waivers in the app on day one?
- **D4. The AI agents.** Answered: in the MVP, under the proposal model in `docs/agents/AI-AGENTS.md`. Still open: whether the summary agent stores its output, and how long a proposal stays open (AI-AGENTS.md, decisions).
- **D5. The licence for the code** (proprietary or open source), before any camp sees it.
- **D6. Which camp is the pilot,** and whether its data is real or mock. This sets the date for the go-live gate.

## 6. Proposed sequence

1. **MVP, now:** close the phase 5 gate (section 4, phase 5 MVP rows); email for check-in codes; the phase 4 exit tests; owner acceptance on phones.
2. **Pilot on mock data:** one camp runs a season on the production build with mock data. Collect what staff actually use.
3. **Go-live gate (1.0):** part B of phase 8, the minimal phase 6 items (waivers if D3 says so, the three reports), manual plan assignment, the licence decision, the penetration test (per D2).
4. **1.0 release:** the pilot moves to real data.
5. **1.x, in order of pilot demand:** reminders, parent portal, instructor portal, online payments, plans and locks, conflict detection, attachments.

## 7. Consequences for the docs

Once the owner agrees with sections 4 and 5:

- `docs/ROADMAP.md`: rename phases to releases (MVP, 1.0, 1.x) and move the rows.
- `docs/phases/05-staff-board.md`: replace the "AI assistant" section with a link to `docs/agents/AI-AGENTS.md`; attachments to 1.x.
- `docs/phases/06-comms-extras.md`: split into the MVP slice and the 1.x slice.
- `docs/phases/07-licensing-plans.md` and `08-payments-go-live.md`: mark which parts are 1.0 and which are 1.x.
- `docs/postrelease/01-scheduling.md`: keep as the 1.x scheduling spec; remove the phase 4 leftovers that move to the MVP.
- Fix the typo in `docs/ROADMAP.md` (the post-release row says "planned for phase 6 or 6").
