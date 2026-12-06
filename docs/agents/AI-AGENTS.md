# AI agents: spec by area

Status: draft for owner review. Nothing here is built yet. The Work section comes first, with the staff board (Phase 5). The Operations section follows the session and class work (Phase 4). Decisions that need the owner are listed at the end of each section.

## Principles (both sections)

1. **Agents propose, people approve.** An agent never changes a record people own. It creates a proposal, and a person accepts, edits or rejects it (Phase 5 spec, decision 3).
2. **Proposals have an explicit lifecycle:** `proposed`, then `approved` or `rejected`, then `applied` (ADR 0003, decision 4). Only `applied` changes data, and only through the normal services, so the same rules and audit apply.
3. **No children's data.** Agents never read registrations, family contacts, medical notes or check-in records. A later privacy review may allow named fields, one at a time (Phase 5 spec, decision 4).
4. **Audit everything.** Each proposal, approval, rejection and applied change is logged with the agent's identity and the approving person.
5. **Agent accounts are marked as agents.** They cannot be project members, cannot hold a person role, and cannot approve their own proposals.
6. **Off by default, per camp.** A camp switches agents on. With agents off, the app is a plain board and shows no agent UI.
7. **Models sit behind an interface.** Calls go through one gateway (the Vercel AI Gateway, when built). No provider SDK in domain code, so the model can change without touching the rules.
8. **Scope is explicit.** An agent only sees the projects or sessions its owner has named for it, and only the fields listed in its spec below.

## Work section

Work is the staff board and projects: tasks, columns, comments and project planning.

### Agents

**Triage agent.** Reads new tasks in its named projects and proposes:

- a column,
- a priority,
- an assignee from the project's members,
- a link to a possible duplicate task.

It does not move, delete or comment on a task, and it does not change membership.

**Summary agent.** Writes a weekly summary of a project for its members: what moved, what is blocked, what is due. Read-only: it creates a summary, never a task change.

### Inputs and outputs

| Agent   | Reads                                                           | Writes                               |
| ------- | --------------------------------------------------------------- | ------------------------------------ |
| Triage  | Task title, description, column, priority, labels, project name | Proposal only                        |
| Summary | Task titles, columns, due dates, activity lines                 | A summary document, shown to members |

Comments and subtasks are not read in v1, because people write freely in them and they may mention children.

### Approval

- A task proposal is approved by a project member with the board permission (`tasks:manage_board`), or by an admin.
- An approval is recorded with the person's name. The agent's name is kept on the proposal.
- A proposal waits for a person. Nothing is approved automatically in v1.

### Decisions the owner needs to make

1. Should a project member who is not a board manager be able to approve task proposals?
2. How long does a proposal stay open before it expires? (Suggested: 14 days.)
3. Should the summary agent's output be stored, or only shown once?

## Operations section

Operations is sessions, classes, prices and capacity: the work that sets up a camp before families register.

### Agents

**Session drafter.** From a brief, drafts a session and its classes: names, dates, age ranges, capacity, the price and any discount. Example brief: "Winter camp for 5 to 12 year olds, watercolor for 5 to 8 and acrylic for 9 to 12, 10 seats each".

**Clash checker.** Read-only. Flags, on a draft or a proposal:

- a room or instructor booked for two classes at the same time,
- an age gap that leaves a band of children with no class,
- a capacity that does not match the room.

### Inputs and outputs

| Agent           | Reads                                                                                 | Writes                          |
| --------------- | ------------------------------------------------------------------------------------- | ------------------------------- |
| Session drafter | The brief, the camp's existing sessions, rooms and instructors (names and times only) | Proposal of a draft session     |
| Clash checker   | Session and class times, rooms, instructor assignments, age ranges                    | Warnings attached to a proposal |

### Hard limits

- **Never publish.** Publishing a session is a person's action.
- **Never set or change a price or discount.** The agent may suggest a price in its brief, but the approver enters and confirms the amount. Money always has a person's name on it.
- **Never open sales, enrol a child or change capacity.** Those are staff actions.
- **Never read registrations or waitlists.** Those hold children's data.

### Approval

- A session proposal is approved by an admin or owner, because it sets what families see and what they pay.
- Warnings from the clash checker must be read before approval. The approver sees them on the proposal, and can approve with a note.
- Approval creates a draft session. A person then publishes it.

### Decisions the owner needs to make

1. Should staff (not only admins and owners) be able to approve session drafts?
2. Does a clash warning block approval, or only warn? (Suggested: warn only, with a note required.)
3. Should the session drafter see last year's sessions, to reuse names and age bands? (Suggested: yes, names and times only, no registrations.)

## Out of scope for version 1

- Any agent that reads registrations, waitlists, medical notes, family contacts or check-in records.
- Any agent that messages families or staff outside the app.
- Automatic approval of any proposal.
- Using camp data to train or fine-tune a model.
- Any agent that sets money fields without a person entering them.

## Open questions for the owner, across both sections

1. Which model provider, and in which region, may camp text be processed in? The Vercel AI Gateway routes requests, but the provider still receives the text.
2. Is a camp's task text allowed to leave the app for a model call before the privacy review is complete? (Suggested: no, until the review is done.)
3. Should agent activity be visible to all staff, or only to admins and owners?

## Links

- Phase 5 staff board spec: `docs/phases/05-staff-board.md`
- Access and lifecycles: `docs/adr/0003-access-identity-and-lifecycles.md`
- Roles and permissions: `docs/ROLES.md`
