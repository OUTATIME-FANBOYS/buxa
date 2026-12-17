# Server-side permission checks: first pass

**Date:** 2026-12-17
**Scope:** `layers/server/src/**/*Service.ts` (service methods that act for a user), against the v0.7 proposal in `docs/ROLES.md`.
**Status:** first pass by counting. It is not a complete review. Items marked **not verified** need a read-through before the v0.7 work relies on them.

## Method

1. Count `assertAllowed`, `authorize(` and `can(` calls per service file, and count the service methods.
2. Read the files with zero or low counts to see whether they check through a helper instead.
3. Note which checks are only in the UI. Hiding a button or a sidebar item is not a check.

## Results by file

| Service file                              | Checks | Methods | Note                                                                                             |
| ----------------------------------------- | -----: | ------: | ------------------------------------------------------------------------------------------------ |
| `attendance/createAttendanceService.ts`   |     16 |       9 | Check-in and check-out are scoped to assigned classes for teachers.                              |
| `classes/ClassService.ts`                 |     34 |      28 | Covers classes, enrolments and assigned scope.                                                   |
| `classes/EnrolmentService.ts`             |      4 |       2 | Has permission checks; not read.                                                                 |
| `credentials/createCredentialService.ts`  |      7 |       6 | Badges. Has permission checks; not read.                                                         |
| `gate/createGateService.ts`               |      4 |       9 | **Not verified.** Only 4 checks for 9 methods. Each method needs a read.                         |
| `groups/GroupService.ts`                  |     16 |      13 | Has permission checks; not read.                                                                 |
| `holds/SeatHoldService.ts`                |      6 |       6 | Has permission checks; not read.                                                                 |
| `invites/createInviteService.ts`          |      4 |       5 | **Not verified.** Only 4 checks for 5 methods.                                                   |
| `kanban/KanbanService.ts`                 |     28 |      26 | Has permission checks; not read.                                                                 |
| `memberships/createMembershipService.ts`  |      4 |       3 | Has permission checks; not read.                                                                 |
| `people/createPeopleService.ts`           |     22 |      15 | Has permission checks; not read. Medical and contact fields need a field-level read (see below). |
| `registration/RegistrationService.ts`     |     22 |      20 | Has permission checks; not read.                                                                 |
| `calendar/CalendarService.ts`             |      2 |       3 | **Not verified.**                                                                                |
| `projectSummary/ProjectSummaryService.ts` |      3 |       2 | Has permission checks; not read.                                                                 |

## Services that check through a helper, not `authorize`

These are not gaps, but a count of `authorize` alone misses them.

- **`projectInvites/createProjectInviteService.ts`:** every method calls `requireInviter`, which uses `canInviteToProject`. Seen in the file read; the helper itself is not read.
- **`proposals/createProposalService.ts`:** every review goes through `requireReviewer` and `canReviewProposal`. Seen in the file read; the helper itself is not read.
- **`assistant/AssistantService.ts`:** the assistant acts for the signed-in user through tool calls. **Not verified.** Each tool must run with the caller's permission and scope, not a wider one. This matters because the assistant can read and write on the user's behalf.

## Services with no checks of their own

- **`attendance/AttendanceService.ts`, `gate/GateService.ts`, `invites/InviteService.ts`, `memberships/MembershipService.ts`, `credentials/CredentialService.ts`, `people/PeopleService.ts`:** these are interfaces or thin wrappers. The checks should live in the `create*Service` file that implements them. Not verified: each implementation must be read to confirm this.
- **`publicSessions/PublicSessionService.ts`:** public by design. No user actor. Needs a separate review for what it exposes.

## Gaps and risks to fix in v0.7

1. **Field-level checks are not yet confirmed.** The safe-field allowlist for instructors (`docs/ROLES.md`) needs each read of a camper record to filter fields on the server. Today the people service checks the action, not the individual fields. **Not verified** for medical and contact fields.
2. **Scope is not in every check.** Most checks pass a resource with `assignedToClass` only. The v0.7 scopes (`own children`, `own record`, `desk`, date and working-day windows) have no place in the check yet.
3. **Deny by default.** Some checks may allow when a record is missing. Each `if (!found) return` path needs reading.
4. **Audit coverage.** Check-in and check-out writes are audited (`attendance.check_out` in `PgCheckInWrites.ts`). Grant changes, family-link changes and medical reads are not verified.
5. **Composers.** The `composers/` layer calls services. This pass did not check it for direct repository calls that skip a service.

## Next steps

- Read the **not verified** files and record each method's result in this document.
- Decide the scope model before adding scope to the checks, so the change is made once.
- Add the field-level filter for instructor reads, with a test per field from the allowlist.
