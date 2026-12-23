# Post-release: AI-native Buxa

Status: **proposal for owner decision. No code yet.** Roadmap row: "AI-native".
Depends on: 1.0 (including the privacy items of phase 8), the Phase 6 assistant, and conflict detection (`01-scheduling.md`).

## Goal

Today a person goes to Ask Buxa. In an AI-native Buxa, the work comes to the person: Buxa notices a gap, drafts the fix and waits for approval. Staff mostly review and approve instead of filling in screens.

## Rules that do not change

- Plain rules detect. "A class with no instructor" needs no model.
- The model drafts and explains. A person approves before anything is saved.
- The assistant acts with the signed-in person's permissions, and every proposal and decision is audited.
- Children's names, health data and guardian contact details are not sent to the model (`../specs/agents.md`).
- Every screen still works with the assistant switched off.

## Stages

Each stage is useful on its own. Do not start the next one until people act on the suggestions of the one before.

| Stage            | What                                                                                           | Needs                                                     |
| ---------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| 1. Daily queue   | Two or three checks on Home: unstaffed classes, pick-up gaps. No model.                        | Scheduled checks; the proposal inbox                      |
| 2. Drafted fixes | The assistant proposes the fix for a queue item: "two staff are free, assign one?"             | Every action the fix uses also available to the assistant |
| 3. Camp rules    | Ratios and preferences stored per camp, so drafts fit the camp                                 | The rules model in `01-scheduling.md`                     |
| 4. Season setup  | A described season becomes one plan of sessions, classes, rooms, staffing and tasks to approve | The rules-based planner (#505), built first               |
| 5. Events        | A change, such as an absent staff member, produces proposed cover and a draft message          | Staff absence records; camp messages with a screen        |

Questions such as "which sessions will be understaffed in July?" grow with the assistant's read tools and need no stage of their own.

## Fit with the current plan

- **Reuses:** the propose-then-confirm step and audit log (phase 6), the agent screens (#507), the planner (#505), conflict detection (1.x) and scheduled jobs (reminders, phase 7).
- **Changes a decision:** `../ROADMAP.md` lists auto-scheduling under "Not doing yet", and the release plan cuts it. Stage 4 needs that reopened, limited to drafts a person approves.
- **Blocked by a rule:** turning a pasted registration email or spreadsheet into people and households would send personal data to the model. It is left out until the owner decides otherwise. A fixed-column import without a model avoids the problem.

## Decisions for the owner

1. Does this come after conflict detection, or does stage 1 (no model) move earlier?
2. May stage 4 reopen auto-scheduling?
3. Should importing records ever use a model, and under what terms?
