# Staff board: tasks and projects per camp

Status: **spec for review.** The board is built in the browser (`apps/shared/src/kanban`, the Work pages under `/camp`). Moving it to Postgres has not started: there is no tasks table yet. Roadmap row: "ops, staff board (existing kanban): move onto the new backend, scoped per org; existing tests ported or replaced."
Depends on: phase 1 (one app, camp shell). Runs alongside phases 2 to 5, not in sequence.

## Words we use

- **Board**: a set of columns for one project (for example, "Summer 2027 Registration").
- **Task**: a unit of staff work with an owner, due date, priority and optional subtasks and comments.
- **Project**: a group of boards and tasks for one part of the camp (registration, facilities and safety, staff hiring).
- **Agent**: an automated assistant that proposes changes to tasks. Its proposals need approval; it never changes data alone.

## Decisions

1. **Tasks move to the database**, scoped per camp with row-level security, the same pattern as phase 1. The browser-only store is retired. Its boards were test data, so nothing is imported: boards restart in the database.
2. **Existing behaviour is kept**: columns, drag and drop, filters, subtasks, comments, activity, the timeline and calendar views.
3. **Agents propose, people approve.** Agent proposals are recorded with the approving person and kept in the audit log.
4. **No real personal data in tasks** until the privacy review is complete. Tasks must not hold children's names or medical notes (guidance shown in the task form).
5. **Projects work like Trello boards.** A project is private by default. The person who creates it picks the people who can see it, and they can add or remove members later.
6. **Who sees what.** Owners see the projects they have the board permission for. Admins see every project in the camp. Staff and viewers see only the projects they are members of.
7. **Outside people can be members.** A member may be someone who is not yet in the camp. Inviting them creates their person record and an invite email (expires in 7 days, works once). They sign up with the invite's email address (no login is created by the invite), then open the invite link, which links their login to the person and adds the project membership. The flow for outside people (for example a participant flow) is decided later, but the project model must allow it.
8. **Concurrent edits are refused, not merged.** Each task has a version. A save from a stale version is refused, and the person reloads. The board refreshes in the background when something changes.

## Acceptance criteria

- Tasks, boards and projects are stored in the database per camp and visible only to that camp's members.
- Every existing board view works on the database data, with the same keyboard and drag behaviour.
- Attachments are stored in object storage (not in the database), size-limited, and checked for type.
- Agent proposals need an approval, and the approval is recorded.

## Exit tests (must pass in CI before the phase is done)

- Tenant isolation: one camp cannot read another camp's tasks (database and API tests).
- Permissions: a viewer cannot create or move a task; staff can; only admins can delete a project.
- Port: the existing kanban tests are ported or replaced, and each removed test is listed in the PR with its replacement.
- Agent: a proposal cannot change a task until an approval is recorded.

## AI assistant: agents that act for the signed-in person

Decided: this is part of phase 5, after the staff board is in the database.

Admins and staff can ask an AI assistant to do camp work in plain words (create a camp, add or update classes and sessions, assign teachers, move tasks). The assistant connects through the app's MCP server, and each request runs with the signed-in person's permissions.

Rules:

1. **The person's permissions apply.** The assistant acts as the signed-in person. A teacher asking for a new class is refused by the same check as the screen. Nothing is granted to the assistant itself.
2. **Create, delete and archive need approval.** The assistant drafts the change, shows exactly what it will do, and the person confirms it. Owner-only actions stay with the owner.
3. **Children's data stays out of the model.** Guardian contact details, medical notes and camper records are never sent to an AI provider, and the assistant has no tool that reads them.
4. **Everything is audited.** Each action records the person and the assistant as the actor, with the request and the approval.
5. **Prompt input is untrusted.** Text in a task, a camp name or a form answer can contain instructions. The assistant treats it as data, and an instruction inside data never changes what it is allowed to do.
6. **A kill switch per camp.** The owner can turn the assistant off for the camp.

Status of rule 3 (2026-12-10): not yet true for task text. A task can name a child today, and the assistant can read that text. The hiding rule, mentions and the leak test are in progress on the camp assistant branch, with the flag off. The step-by-step checklist is in `docs/assistant-privacy.md`.

Acceptance: an admin can create a camp and a class by conversation, with a confirmation step before anything is saved; a teacher asking to create a class is refused and the refusal is audited; a guardian's contact details never appear in any request to the provider.

## Not in this phase

Notifications by email, external integrations (Slack, Google Calendar), time tracking.

## Open for review

- Whether tasks can be linked to a session or a camper (useful, but adds a privacy question).
- Whether the agent feature stays in the product at all for camps.
