# Parent portal

Status (2026-12-23): **built in phase 6, behind `PARENT_PORTAL` (off by default).** Built: the guardian link table and accept page (`/parent/link/<token>`), row-level security through `guardian_can_see_person`, and the `/parent` home, child page (with emergency contact and badge), schedule, attendance and own contact details. An admin or owner creates and cancels a link on the parent's person page, and removes the sign-in there once accepted; a link lasts 7 days, works once, opens only for an account with the guardian's email address and is audit logged (#642). **Not built:** guardian edits to a child's details, membership purchases and registration status for parents beyond what the child page shows, and the security review. The text below is the original access design. This spec is the access design that must be proven before any real parent signs in. Depends on the person and login split (ADR 0003, point 2, and #475).

## What a parent sees

A signed-in parent sees only the children in their household (a guardian link), and only these records for those children:

- **Child details:** name, date of birth, class, schedule, room, instructor.
- **Student details:** emergency contact and the child's medical and emergency details. Parents can view them; updating them is an open question below.
- **Badge:** the check-in badge for pickup. The badge token is shown on the screen and never stored in the clear (see `badgeCipher.ts`).
- **Membership:** plan, start and end dates, and revoked status.
- **Registration:** the registration status and its uploaded files, but not other families' files.
- **Attendance and check-ins:** their child's own history only.

A parent never sees another household, staff notes, other children in the camp, or the camp's staff areas.

## Access model

This is the part that must be right before launch. Today every policy is keyed on the camp. A parent is not a camp member, so the parent path is separate.

1. **Login to person.** A parent's login links to exactly one `people` row through `people.user_id`, created by the invite flow (#475).
2. **Guardian link.** `household_members.is_guardian = true` gives a person access to the children under 18 in that household. A guardian who is not in the household sees nothing.
3. **Row-level security.** Each table a parent can read gets a policy that checks the household link: the row's person is a household member of a household where the current person is a guardian. The policy is one SQL function, `guardian_can_see_person(person_id)`, called from every parent policy, following ADR 0003 point 1.
4. **No camp role.** A parent holds no `org_members` role. The app grants the parent screens by checking the guardian link, not a role.
5. **Staff rules unchanged.** Staff policies still apply to staff logins. A login with both a staff role and a guardian link keeps both, and each path is tested separately.

## Tables a parent reads

| Data               | Table                                                               | Parent policy                                                   |
| ------------------ | ------------------------------------------------------------------- | --------------------------------------------------------------- |
| Child details      | `people`                                                            | guardian of the child's household                               |
| Class and schedule | `enrolments`, `sessions`, `classes` (after #497, the renamed names) | child is enrolled                                               |
| Membership         | `memberships`                                                       | child's person is in the household                              |
| Badge              | `credentials` (token encrypted at rest)                             | child's person is in the household                              |
| Check-ins          | `check_ins`                                                         | child's person is in the household                              |
| Registration       | `registrations`, `registration_files`                               | child's person is in the household, and the file is the child's |

## Tests (CI, must pass before launch)

- A guardian sees their own child and nothing else in the same camp.
- A guardian of household A cannot read household B, even in the same camp.
- A parent login with no guardian link sees no children.
- A staff login keeps staff access, and the parent path does not widen it.
- A parent cannot write to any child record, except the fields the owner approves below.
- Registration files: a parent sees only their child's files, and a file's bytes are never returned to a user who lacks the link.
- The badge token shown to a parent decrypts only for that child.

## Screens

Built after the access tests pass, in this order: child list and child details, then membership and registration status, then the badge, then attendance and check-in history. Each screen is read-only at first.

## Not in this spec

Payments and balances (phase 8), messages and notifications (phase 6 comms), the instructor portal (1.x), and the staff mobile app.

## Open questions for the owner

1. Can a parent update their child's medical and emergency details? The roadmap says yes. Any change should be audited and shown to staff.
2. Does a parent see attendance for other days in full, or only check-in and check-out?
3. Who can grant a guardian link: staff only, or the guardian who is already on the household?
4. Which pilot camp runs the portal first, and does it need the data on its own database?
