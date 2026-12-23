# Camp assistant: child-data protection

Status as of 2026-12-23. Ask Buxa is built and merged (phase 6, released in v0.6.0). It is off for every camp until the owner switches it on, and it answers only when a model key is set.

This records the rule in `docs/phases/05-staff-board.md`, "AI assistant", rule 3 (children's data stays out of the model): how it is enforced, its known gaps and what is still the owner's decision. The flow is drawn in `docs/HLD.md`, section 6.5.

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

Chats are saved per person per camp. Row-level security lets only that person read them, the camp owner included. A saved answer holds its text and which lists were read, never the rows; a draft is saved as its id, so a reopened chat shows its current state. A person can delete a chat at any time.

**Access.** Each saved message records what the person could see when it was written: their read permissions (child details among them), whether child data could reach the model, for an instructor's restricted view their classes, and for anyone who is not an admin or owner the projects they belong to. Once any of those is lost, the replies written under it are shown as hidden and nothing saved under it is sent to the model; the person's own words stay visible to them. Messages saved before this was recorded count as out of reach. The camp's switches count too: once reading an area is switched off, answers that read it (and follow-up answers that could repeat them) are hidden and not sent, and a draft or proposal is hidden once its area is switched off altogether. A refusal message is not tied to an area. The assistant reads nothing through guardian links, so they are not recorded.

**What is kept.** Audit rows and drafts hold the request only after names and phone numbers are removed (the same filter as for the model, with the same gaps). A draft's proposed values (session and class names, ids) are kept as typed, because creating needs them. Request text stored before this filter was removed from drafts when that filter was added; audit rows cannot be rewritten.

**For how long.** A chat is hidden 30 days after it was started. Its rows are deleted when its owner next opens the panel, and by the database's daily job (see `docs/deploy.md`), which also removes the request text of drafts older than 30 days that were never confirmed. Deleting a chat does not delete its drafts or audit rows.

## The rule

From the owner's decisions:

- A board member without child access must not see task text that mentions a child, in the UI or in the assistant.
- Hide the text only, not the task. The viewer sees "This task mentions a camper". Status, assignee and due date stay visible and editable.
- The writer is warned on save when their text will be hidden from some viewers.
- Mentions are the main path for new text (a structured reference to a child, shown per viewer). Free text that names a child is the safety net and the way existing text is handled.
- The original rule was that nothing is enabled until flag-on-save and backfill were also in. Those are still not built (see "Not built").

## The permission

`people:read_child_details`, defined in `libs/domain/src/permissions.ts`.

- Granted to staff, admin and owner. Not to viewers.
- Kept separate from `people:read_contact`, so a role can later be given one without the other. Today every role that has one has the other.
- Role grants are in code, so there is no SQL to reverse. Reverting is removing the line from `STAFF`.
- The hiding rule will check this permission only, through one helper in the shared permission layer. No role-name checks.

## How child-linked task text is handled

- **The assistant never gets child-linked text, whatever the person's permission.** A task linked to a child is sent with a hidden title and a `mentionsCamper` flag. Staff see the names on screen; the model does not.
- **The model never gets task descriptions, subtasks or comments**, on any task.
- **Titles of tasks that link no child are sent after name masking.** A name the masking misses (see the gaps above) would be sent.
- **`ASSISTANT_CHILD_DATA`** is still read from configuration and changes nothing. Leave it `0`.
- **Activity lines** for a child-linked task show the hidden title to a person without `people:read_child_details`.
- **Text edits** to such a task need `people:read_child_details`.
- The leak test is `layers/server/src/assistant/__tests__/childLeak.test.ts`.

## Not built

- Flag on save and "convert to mention" for a child named in free text.
- A backfill over existing free text.
- Redaction of dates of birth and medical details typed into free text (no tool reads those fields).

## Open items (owner)

1. Legal and privacy sign-off has not been recorded.
2. Confirm the model gateway's data retention terms.
3. `docs/RELEASE-PLAN.md` marks "Tasks linked to a session or camper" as cut; mentions exist in the schema and in the assistant's task view. Confirm which is intended.

## How to check this document is still true

- The tool rules: `layers/server/src/assistant/catalogue.ts`. What is sent: `requestBuilder.ts` and `nameMask.ts`.
- `people:read_child_details` is granted to staff and above, not viewers: `libs/domain/src/permissions.ts`.
- `npm test` runs the assistant tests, including the leak test.
