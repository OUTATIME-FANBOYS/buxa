# Server-side permission checks: first pass

**Date:** 2026-12-17
**Scope:** `layers/server/src/**/*Service.ts` (service methods that act for a user), against the v0.7 proposal in `docs/ROLES.md`.
**Status:** first pass by counting. This page keeps the method and the results; follow-up items are tracked privately.

## Method

1. Count `assertAllowed`, `authorize(` and `can(` calls per service file, and count the service methods.
2. Read the files with zero or low counts to see whether they check through a helper instead.
3. Note which checks are only in the UI. Hiding a button or a sidebar item is not a check.

## Results by file

| Service file                              | Checks | Methods | Note                                                                |
| ----------------------------------------- | -----: | ------: | ------------------------------------------------------------------- |
| `attendance/createAttendanceService.ts`   |     16 |       9 | Check-in and check-out are scoped to assigned classes for teachers. |
| `classes/ClassService.ts`                 |     34 |      28 | Covers classes, enrolments and assigned scope.                      |
| `classes/EnrolmentService.ts`             |      4 |       2 | Has permission checks.                                              |
| `credentials/createCredentialService.ts`  |      7 |       6 | Badges. Has permission checks.                                      |
| `gate/createGateService.ts`               |      4 |       9 | Counted.                                                            |
| `groups/GroupService.ts`                  |     16 |      13 | Has permission checks.                                              |
| `holds/SeatHoldService.ts`                |      6 |       6 | Has permission checks.                                              |
| `invites/createInviteService.ts`          |      4 |       5 | Counted.                                                            |
| `kanban/KanbanService.ts`                 |     28 |      26 | Has permission checks.                                              |
| `memberships/createMembershipService.ts`  |      4 |       3 | Has permission checks.                                              |
| `people/createPeopleService.ts`           |     22 |      15 | Has permission checks.                                              |
| `registration/RegistrationService.ts`     |     22 |      20 | Has permission checks.                                              |
| `calendar/CalendarService.ts`             |      2 |       3 | Counted.                                                            |
| `projectSummary/ProjectSummaryService.ts` |      3 |       2 | Has permission checks.                                              |

## Services that check through a helper, not `authorize`

These are not gaps, but a count of `authorize` alone misses them.

- **`projectInvites/createProjectInviteService.ts`:** every method calls `requireInviter`, which uses `canInviteToProject`.
- **`proposals/createProposalService.ts`:** every review goes through `requireReviewer` and `canReviewProposal`.
- **`assistant/AssistantService.ts`:** the assistant acts for the signed-in user through tool calls. Counted. Each tool must run with the caller's permission and scope, not a wider one. This matters because the assistant can read and write on the user's behalf.

## Services with no checks of their own

- **`attendance/AttendanceService.ts`, `gate/GateService.ts`, `invites/InviteService.ts`, `memberships/MembershipService.ts`, `credentials/CredentialService.ts`, `people/PeopleService.ts`:** these are interfaces or thin wrappers. The checks should live in the `create*Service` file that implements them.
- **`publicSessions/PublicSessionService.ts`:** public by design. No user actor.

## Rules decided

1. Every read of a camper record filters fields on the server by the reader's role (`docs/ROLES.md`).
2. Every permission check carries the scope it applies to.
3. A missing record is refused, never allowed.
4. Grant changes, family-link changes and medical reads are audited.
