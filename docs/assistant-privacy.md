# Camp assistant: child-data protection

Status as of 2026-12-10. Branch `v0.5/feat/camp-assistant`, PR #511 (base `Phase5`). Nothing in this document is enabled for anyone yet.

This is the working checklist for the rule in `docs/phases/05-staff-board.md`, "AI assistant", rule 3: children's data stays out of the model. It records what is built, what is behind the flag, what has not run against Postgres, and what is still the owner's decision.

## The rule

From the owner's decisions:

- A board member without child access must not see task text that mentions a child, in the UI or in the assistant.
- Hide the text only, not the task. The viewer sees "This task mentions a camper". Status, assignee and due date stay visible and editable.
- The writer is warned on save when their text will be hidden from some viewers.
- Mentions are the main path for new text (a structured reference to a child, shown per viewer). Free text that names a child is the safety net and the way existing text is handled.
- Nothing is enabled until all of Phase 4 is in, because mentions alone leave existing free text exposed.

## The permission

`people:read_child_details`, defined in `libs/domain/src/permissions.ts`.

- Granted to staff, admin and owner. Not to viewers.
- Kept separate from `people:read_contact`, so a role can later be given one without the other. Today every role that has one has the other.
- Role grants are in code, so there is no SQL to reverse. Reverting is removing the line from `STAFF`.
- The hiding rule will check this permission only, through one helper in the shared permission layer. No role-name checks.

## Steps

| Step      | What                                                                                 | State                                                                                                                                                   |
| --------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1         | Exposure check: can real users or a real model provider reach the assistant?         | Done. No real provider in any code path (`runtime.ts` always builds the fake model). Real users: not verified for Vercel preview builds of this branch. |
| 2         | Cursor binding: signed page cursors bound to person, camp, tool and filters          | Done in `c37dd66e`. HMAC-SHA256 under `ASSISTANT_CURSOR_KEY`. Unit and service tests.                                                                   |
| 3         | Review `321ede4a..8dff647d` for unexpected changes                                   | Done. Two stray comments fixed in `c37dd66e`.                                                                                                           |
| 4A        | Mentions: migration, the permission, and the shared hiding rule                      | Migration `0022_task_child_mentions.sql` and the permission are written. Hiding rule, mention storage, and the assistant's task reads are not started.  |
| 4B        | Flag on save and one-click "convert to mention"                                      | Not started.                                                                                                                                            |
| Backfill  | Dry run of existing free text, with counts                                           | Not started.                                                                                                                                            |
| Leak test | Compares the assistant and the UI against each role                                  | Not started.                                                                                                                                            |
| Phase 3   | Redaction backstop: roster names to "[camper]", phone, email, date of birth, medical | Not started.                                                                                                                                            |
| Phase 5   | This document, the flag checklist, and legal/privacy sign-off                        | This document is the checklist. Sign-off is open (see below).                                                                                           |

## What is merged, behind the flag, and untested against Postgres

- **Merged to the branch and pushed:** signed cursors, the read audit row (`assistant.read`, with its cursor field), the read cap of 25, the truncation note, the `ASSISTANT_CHILD_DATA` config value (off by default, read but not yet used to hide anything), and the permission.
- **Behind the flag:** the assistant as a whole is off for every camp by default (`orgs.assistant_enabled`, owner-only). `ASSISTANT_CHILD_DATA` stays `0`.
- **Tested against Postgres in CI (commit `352e08af`):** the assistant tenant isolation tests, including the new check that an `assistant.read` row keeps its cursor and that staff cannot read it. The database job passed on that commit.
- **Not yet tested against Postgres:** migration `0022_task_child_mentions.sql`, which has not been run by CI, because the CI run above was before it was written. The new permission is code only and is covered by the domain unit tests.

## Open items

1. **Migration numbers (resolved locally).** This branch has `0021_camp_assistant.sql` and `0022_task_child_mentions.sql`. The parent portal branch, rebased onto this one, has its migration renamed to `0023_parent_portal.sql`, and its two pinned migration lists updated. Nothing is pushed for the parent portal yet; it needs a PR, and that PR must land after this one.
2. **Scope conflict with the release plan.** `docs/RELEASE-PLAN.md` lists "Tasks linked to a session or camper" as **Cut** until the assistant is revisited. Step 4A reintroduces that link. The owner should confirm that the revisit is now.
3. **Legal and privacy sign-off.** This is for the owner and the team. It has not been decided here.
4. **Vercel previews.** Check whether this branch gets a preview deployment with a real database. If it does, the exposure answer in step 1 needs revisiting.

## How to check this document is still true

- `ASSISTANT_CHILD_DATA` is `0` in every environment: `grep -rn ASSISTANT_CHILD_DATA` in the Vercel project settings.
- `people:read_child_details` appears in `STAFF` and not in `VIEWER`: `libs/domain/src/permissions.ts`.
- The migration list ends at `0022` on this branch: `ls libs/db/migrations`.
