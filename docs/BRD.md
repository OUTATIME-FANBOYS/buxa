# Business requirements document: Buxa

Status: draft for review. Date: 2026-12-05, updated 2026-12-23. Owner: product owner (to name). Companion: [HLD](HLD.md).

This document says what Buxa must do for the people who run camps, and why. It does not say how; that is in [HLD.md](HLD.md). Phase-by-phase scope and exit tests are in [ROADMAP.md](ROADMAP.md) and `docs/phases/`. Roles are defined in [ROLES.md](ROLES.md).

## 1. Purpose

Buxa is a camp management platform. A camp runs on people, families, sessions and daily presence. Today that information is spread across spreadsheets, paper sign-in sheets and chat. Buxa keeps it in one place, with one set of rules about who may see and change it.

## 2. Users and their needs

| Who                   | What they need                                                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Camp owner            | Set up the camp, invite its team, control everything, including deleting the camp.                                                                           |
| Camp admin            | Run the camp day to day, manage the team's access, and see the audit log.                                                                                    |
| Staff                 | Check children in and out, keep families' details current, run sessions and classes, and work the staff task board.                                          |
| Viewer                | See what they are allowed to see, without changing anything.                                                                                                 |
| Teacher or instructor | See the classes and sessions they teach. Their account cannot sign in until invited.                                                                         |
| Family (guardian)     | See their children, schedule, attendance and badges. The family portal is built and off by default; families cannot yet be sent a sign-in link from the app. |

Children are the people the platform is most responsible for. The product must treat a child's record, pickup rules and check-in history with more care than any other data.

## 3. Business goals

1. **Safe check-in and check-out.** Only authorised adults collect a child. Every movement is recorded.
2. **One source of truth.** A family, a membership and a session exist once, and every screen reads the same record.
3. **Fast at the gate.** The ROADMAP sets a target of 5 seconds for a check-in on a real phone. Measure it before each release.
4. **Trust.** Every change to a child's record, a membership or a team member's access leaves an audit trail.
5. **Multiple camps, one product.** Each camp's data is separate. One camp never sees another's people.

## 4. Scope

### In scope (built or committed)

- People and households: guardians, pickup permission, archive.
- Memberships with computed status (not started, valid, expired, revoked) and badges stored as hashes, with an encrypted copy so they can be shown again.
- Check-in, on-site list, check-out with guardian pickup, attendance log with CSV export.
- Sessions and classes with date ranges, time ranges, age ranges, camp sizes and locations.
- Camp settings and team access by role.
- Staff task board: projects with member access (edit or view), columns, tasks, subtasks, comments, and a calendar view.
- Audit log of changes, readable by admins and owners (there is no audit-log screen yet).
- Registration forms, sign-ups, seat holds, waitlists and confirmation, with the price shown and no payment.
- Groups, rooms and placement.
- Family and teacher portals (off by default).
- Ask Buxa: questions and proposed changes that a person applies.
- Staff reports as CSV.

### Planned (see ROADMAP)

- Waivers and reminders (phase 7; server code exists, no screens).
- Plans, licences and trials per camp (phase 7).
- Online payments and refunds (phase 8), and every item needed before real children's data is held.

### Out of scope for now

- Native mobile apps. A web app, installable as a progressive web app, comes first (see ROADMAP).
- Offline check-in. Check-in needs a connection.
- Scheduling conflict detection and equipment inventory (planned after 1.0).

## 5. Business rules

These rules hold in every phase. The product must enforce them, not rely on people remembering them.

- **BR-1 Pickup.** A child is collected only by an adult the household has authorised for pickup. Changing that authorisation needs the admin or owner role.
- **BR-2 Membership.** A membership is a date range. Its status follows from the dates. A revoked membership is never valid again; a new membership replaces it.
- **BR-3 Badges.** A badge code is looked up by its hash; an encrypted copy lets an allowed person show it again. Reissuing a badge revokes the old one.
- **BR-4 Unknown codes.** A scanned code that is unknown or revoked gets a neutral reply and records nothing.
- **BR-5 Access.** Every action is allowed or refused by the role rules in [ROLES.md](ROLES.md). Refusals say nothing about data the person may not see.
- **BR-6 Audit.** Changes to people, memberships, team access and pickup rules are recorded in the audit log, with who and when.
- **BR-7 Separation.** A camp's data is never visible to another camp. A user may belong to several camps.
- **BR-8 Archive, not delete.** People and tasks are archived or soft-deleted, so that records of past attendance survive. Permanent removal follows the retention rules in [security.md](security.md).

## 6. Requirements

### 6.1 Functional

| ID    | Requirement                                                                                                           | Priority                 |
| ----- | --------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| FR-1  | A camp owner can create a camp and set its name, slug, time zone and clock format.                                    | Must                     |
| FR-2  | An admin can invite team members, change their camp role and remove them.                                             | Must (invite is planned) |
| FR-3  | Staff can add, edit and archive people, and link them into households.                                                | Must                     |
| FR-4  | Staff can issue, reissue and revoke badges, and see a membership's status.                                            | Must                     |
| FR-5  | Staff can check a person in by badge or by name search, and see who is on site.                                       | Must                     |
| FR-6  | Staff can check a child out, choosing an authorised collector.                                                        | Must                     |
| FR-7  | Staff can export the attendance log as CSV.                                                                           | Must                     |
| FR-8  | Staff can create sessions and classes, and see their camp size and enrolment.                                         | Must                     |
| FR-9  | Staff can create projects on the task board, invite members with edit or view access, and move tasks between columns. | Must                     |
| FR-10 | Admins and owners can see the audit log.                                                                              | Must                     |
| FR-11 | Registration: families sign up for a session and class, with confirmation.                                            | Built                    |
| FR-12 | Waitlists and seat counts per session.                                                                                | Built                    |
| FR-13 | Reminders and messages to families.                                                                                   | Planned (phase 7)        |
| FR-14 | Plans and feature access per camp.                                                                                    | Planned (phase 7)        |
| FR-15 | Card payments and refunds.                                                                                            | Planned (phase 8)        |

### 6.2 Non-functional

| ID    | Requirement                                                                                                                                                 |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NFR-1 | **Privacy.** The product holds only mock data until the open items in [security.md](security.md), section 6, are done and the privacy review is signed off. |
| NFR-2 | **Speed.** A check-in completes in about 5 seconds on a real phone on a normal connection.                                                                  |
| NFR-3 | **Availability.** Check-in works during the camp day. A failed release keeps the previous version running.                                                  |
| NFR-4 | **Accessibility.** Screens meet WCAG AA contrast, work with the keyboard, and label every control.                                                          |
| NFR-5 | **Audit.** Every write that changes personal data is logged. The log cannot be edited by the app.                                                           |
| NFR-6 | **Recoverability.** The database has point-in-time recovery from the managed host.                                                                          |
| NFR-7 | **Maintainability.** Business rules live in pure code with tests. Every schema change is a numbered migration that is never edited after it is applied.     |

## 7. Success measures

- Check-in median time at the gate, measured on a real device, is under 5 seconds.
- Zero incidents of a child released to an unauthorised adult.
- Zero cross-camp data exposures found in review or testing.
- Staff can run a full camp day without the paper sign-in sheet, once phase 1 is in use.
- Every phase's exit criteria pass in CI, and a person has used the phase end to end before it is marked done.

## 8. Assumptions and dependencies

- Camps have reliable internet at the check-in point, or a fallback that is handled outside the app.
- Sign-in is provided by a managed identity service. Buxa does not store passwords.
- A managed Postgres host with row-level security and point-in-time recovery is available.
- Camps supply their own mock or test data during evaluation. Real data waits for the privacy review.

## 9. Open questions

1. Who signs off the privacy review, and what is its date?
2. Which camp roles may change pickup authorisations: admins and owners only, as now, or also staff?
3. What is the retention period for archived children's records, and who may request deletion?
4. How does a family get its first sign-in link? The portal is built, but nothing in the app creates the link.
5. Which currency and tax rules apply to payments in phase 8?
6. Does a teacher's account need a sign-in before the teaching view is used?

## 10. Glossary

One word for one thing. The table name is given where the database holds it.

- **Camp:** one organisation running sessions, its own data kept apart from other camps. Screens say "camp"; the database and code say `org` ([ADR 0004](adr/0004-org-in-code-camp-on-screen.md)).
- **Session:** a dated block that holds classes (`sessions`).
- **Class:** what a camper enrols in, over several days (`classes`).
- **Class day:** one date and time of a class (`class_days`).
- **Project:** the staff space that holds tasks (`projects`). "Board" means only the column view of a project's tasks.
- **Household:** a set of people linked to each other as guardians and children (`households`).
- **Member:** never used alone. A **team member** holds a role in the camp (`org_members`). A **household member** is a person in a household (`household_members`). A **project member** is a person with access to a project (`project_members`).
- **Membership:** only the camper's dated pass to attend (`memberships`).
- **Badge:** a code a person presents at check-in.

**The code does not match yet.** The TypeScript type `Class` is a class day and the type `Series` is a class, so fields such as `seriesId` point at a class. The type `Membership` in `libs/contracts/src/index.ts` is a login's role in a camp, not the camper's pass. Renaming these is separate work.
