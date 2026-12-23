# Camp assistant: child-data protection

Status as of 2026-12-10. Branch `v0.5/feat/camp-assistant`, PR #511 (base `Phase5`). Nothing in this document is enabled for anyone yet.

This is the working checklist for the rule in `docs/phases/05-staff-board.md`, "AI assistant", rule 3: children's data stays out of the model. It records what is built, what is behind the flag, what has not run against Postgres, and what is still the owner's decision.

## The model provider (21 December 2026)

The assistant is a real feature, not a demo. Its model is reached through the Vercel AI Gateway (`ASSISTANT_MODEL`, default `anthropic/claude-sonnet-5.6`), and only when `AI_GATEWAY_API_KEY` is set. What leaves Buxa: the system instructions, today's date, the typed question, the tool descriptions, and the allow-listed fields of read results. Email addresses and phone numbers are removed, from the question and the results; dates, times and ids are left. Phone numbers are not caught when written in words or with letters, split by slashes, commas or other words, in non-Latin digits, shorter than seven digits, or shaped like two times or two years (0900-1000, 2015-2020). Any other number of seven to fifteen digits written without spaces is treated as a phone number.

**Names are withheld.** Before each call, every word of a camper's, guardian's, household member's or emergency contact's name (archived people included) is replaced in the question and the results with a placeholder such as `[person 1]`. The server puts the real word back into the model's tool arguments and reply, so a room, class or instructor that shares a camper's name is masked too and still resolves. Matching is by whole word, ignoring case, accents and a possessive, and on the parts of hyphenated and apostrophe names. A camper called May or Summer also masks that ordinary word, which can make the model ask again. **Not caught:** misspellings, nicknames, initials, one-letter names, letters with no accent to strip (ø, ł), names run into other text (including Chinese or Japanese without spaces), people the camp has not recorded, and the names of staff who are only staff. The last 6 messages of the open chat go with each question, through the same filtering. Before a key is added, the owner should confirm the gateway's data retention terms.

**Page context.** A question asked from a session or board page also sends that session's or board's id, after the server has checked the person can read it. No names or other page content go with it.

## What it can read and change

Each tool has one rule (`layers/server/src/assistant/catalogue.ts`): the permission it needs and who may have it. A tool the person lacks is left out of the request, and refused again if called.

- **Admins and the owner** can read every area their permissions allow and can have changes proposed. **Other staff** read only. **An instructor's restricted view** has sessions, classes and, with board access, tasks. **Parents have no assistant in this release.**
- **Counts only for children.** Placement and attendance give the model numbers; children's names appear on screen only. `attendance.now` names adult staff and counts everyone else.
- **Proposals.** A change tool saves nothing. It stores a proposal with record ids, and only the person's Apply button makes the changes, one at a time, each after checking the record is as it was. The model has no tool that applies.
- **Messages to parents** can only be drafted as text in the chat. Nothing is saved or sent.
- **Not included:** alerts for teachers, camp holidays (a proposed date is marked when it is at a weekend or in the past).

## Switches and activity

Camp settings (`/camp/settings`) has one Ask Buxa section for the owner and admins: the camp switch (owner only), who can use it, and read, create and change switches for each area. Reading and creating are on until switched off; changing existing records is off until switched on. A switched-off tool is left out of the request and refused if called, and Apply checks again. Recent activity lists proposals, decisions, refusals and setting changes from the audit log; reads are recorded but not listed.

## Saved chats

Chats are saved per person per camp (migration `0041`). Row-level security lets only that person read them, the camp owner included. A saved answer holds its text and which lists were read, never the rows; a draft is saved as its id, so a reopened chat shows its current state. A person can delete a chat at any time.

**Access.** Each saved message records what the person could see when it was written: their read permissions (child details among them), whether child data could reach the model, for an instructor's restricted view their classes, and for anyone who is not an admin or owner the projects they belong to. Once any of those is lost, the replies written under it are shown as hidden and nothing saved under it is sent to the model; the person's own words stay visible to them. Messages saved before this was recorded count as out of reach. The camp's switches count too: once reading an area is switched off, answers that read it (and follow-up answers that could repeat them) are hidden and not sent, and a draft or proposal is hidden once its area is switched off altogether. A refusal message is not tied to an area. The assistant reads nothing through guardian links, so they are not recorded.

**What is kept.** Audit rows and drafts hold the request only after names and phone numbers are removed (the same filter as for the model, with the same gaps). A draft's proposed values (session and class names, ids) are kept as typed, because creating needs them. Request text stored before this filter was removed from drafts by migration `0042`; audit rows cannot be rewritten.

**For how long.** A chat is hidden 30 days after it was started. Its rows are deleted when its owner next opens the panel, and by the database's daily job (migration `0042`, see `docs/deploy.md`), which also removes the request text of drafts older than 30 days that were never confirmed. Deleting a chat does not delete its drafts or audit rows.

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
| 4A        | Mentions: migration, the permission, and the shared hiding rule                      | Done. Migration `0022`, mention storage (Postgres contract tests), the shared rule in `presentTask.ts`, and the assistant's task view (see below).      |
| 4B        | Flag on save and one-click "convert to mention"                                      | Not started.                                                                                                                                            |
| Backfill  | Dry run of existing free text, with counts                                           | Not started.                                                                                                                                            |
| Leak test | Compares the assistant and the UI against each role                                  | Done in `layers/server/src/assistant/__tests__/childLeak.test.ts`. Runs in unit tests; the Postgres repository contract covers mentions.                |
| Phase 3   | Redaction backstop: roster names to "[camper]", phone, email, date of birth, medical | Not started.                                                                                                                                            |
| Phase 5   | This document, the flag checklist, and legal/privacy sign-off                        | This document is the checklist. Sign-off is open (see below).                                                                                           |

## What is merged, behind the flag, and untested against Postgres

- **Merged to the branch and pushed:** signed cursors, the read audit row (`assistant.read`, with its cursor field), the read cap of 25 (classes: 100, one row per class), the truncation note, the `ASSISTANT_CHILD_DATA` config value (off by default, read but not yet used to hide anything), and the permission.
- **Behind the flag:** the assistant as a whole is off for every camp by default (`orgs.assistant_enabled`, owner-only). `ASSISTANT_CHILD_DATA` stays `0`.
- **Tested against Postgres in CI (commit `352e08af`):** the assistant tenant isolation tests, including the new check that an `assistant.read` row keeps its cursor and that staff cannot read it. The database job passed on that commit.
- **Postgres:** migration `0022_task_child_mentions.sql` is covered by the shared repository contract (mention add, list, remove, and no visibility outside the camp), run against the database. The permission is code only and is covered by the domain unit tests.

## Choices made where the rule was open

- **The assistant never gets child-linked text, whatever the person's permission.** A child-linked task's title is sent as the hidden title, and its `mentionsCamper` flag is true. Staff see the names on screen; the model does not.
- **The model never gets task description, subtasks, comments or camper names**, on any task. These are removed from the allowlist and dropped by the key filter, so a field added under those names is also refused.
- **Titles of tasks that name no camper are sent as written.** A free-text name in such a title can only be caught by the flag-on-save check (step 4B), which is not built. This is the main residual risk.
- **`ASSISTANT_CHILD_DATA` no longer changes what the assistant sees.** It is still read from configuration so existing deployments do not break, but the model never receives child-linked text, so turning it on widens nothing.
- **Activity lines** for a child-linked task show the hidden title and hide subtask text to a person without `people:read_child_details`.
- **Text edits need `people:read_child_details`.** A person without it can still move a task and set status, assignee and dates, but a save that sets `title` or `description` is refused. No role has `tasks:update` without the permission today, so this changes nothing yet.
- **Activity lines are not in any model input yet.** The Summary agent in `docs/agents/AI-AGENTS.md` reads activity; when it is built it must use the same presentation (`presentActivity`), and its allowlist must drop the raw task title.

## Open items

1. **Migration numbers (resolved locally).** This branch has `0021_camp_assistant.sql` and `0022_task_child_mentions.sql`. The parent portal branch, rebased onto this one, has its migration renamed to `0023_parent_portal.sql`, and its two pinned migration lists updated. Nothing is pushed for the parent portal yet; it needs a PR, and that PR must land after this one.
2. **Scope conflict with the release plan.** `docs/RELEASE-PLAN.md` lists "Tasks linked to a session or camper" as **Cut** until the assistant is revisited. Step 4A reintroduces that link. The owner should confirm that the revisit is now.
3. **Legal and privacy sign-off.** This is for the owner and the team. It has not been decided here.
4. **Vercel previews.** Check whether this branch gets a preview deployment with a real database. If it does, the exposure answer in step 1 needs revisiting.

## How to check this document is still true

- `ASSISTANT_CHILD_DATA` is `0` in every environment (it no longer widens anything, but keep it off): `grep -rn ASSISTANT_CHILD_DATA` in the Vercel project settings.
- `people:read_child_details` appears in `STAFF` and not in `VIEWER`: `libs/domain/src/permissions.ts`.
- The migration list ends at `0022` on this branch: `ls libs/db/migrations`.
