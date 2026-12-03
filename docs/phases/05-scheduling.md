# Phase 5: scheduling

Status: **spec for review. No code yet.** Roadmap row: "Scheduling: conflict detection first, auto-schedule later."
Depends on: phases 2, 3 and 4. Auto-scheduling is out of scope for this phase (roadmap: "not doing yet").

## Leftovers from Phase 4

Phase 4 (seats, groups and rosters) is released after these are either done or moved here. Source: `docs/phases/04-seats-rosters.md`.

- **Class series.** The enrolment form still enrols per series by its anchor day, not per series with a day list. The registration form should list each series once (branch `v0.4/feat/series-registration`). The series page is still a panel on the session page, not its own route. Cancelled days should be hidden from the camp calendar, the check-in list and My classes; check which of these are done before scheduling the rest.
- **Family check-in by email (issue #408).** Email delivery is not configured, so no codes are sent and the confirmation email link is missing. Still missing: one QR code for a whole family (the link is per camp), checking a season pass or membership at the gate, and a screen for gate events (they are in the audit log only). Decide whether a parent portal is planned.
- **Camp-wide holds screen.** It was built and then removed. Decide whether to bring it back.
- **Open review questions.** Whether ratio rules differ by session type (day camp, overnight). Whether a camper's group carries over between sessions by default.
- **Verification before release.** The Phase 4 exit tests and the Postgres suites have not been run in the latest work. Run them in CI on the release branch.
- **Seat capacity and report logic.** The planned clean-up of the capacity rule (domain, in-memory store and Postgres) and of the report derivations was parked until after v0.3.1. Its test-first plan is still open.
- **Phase 4 document.** It says "merged into `develop`" and uses the old `apps/server` and `packages/domain` paths. Update it when Phase 4 is released.

## Words we use

- **Resource**: anything scheduled that can clash: a staff member, a room, a piece of equipment (canoe, kiln, robot kit) or a vehicle.
- **Booking**: one use of a resource for a session or a time block.
- **Conflict**: two bookings of the same resource that overlap in time, or a booking that breaks a rule (a staff member's rest period, a room's opening hours).
- **Rule**: a constraint set by the camp (for example, a staff member may not work more than 10 hours a day, or a canoe may not be booked outside daylight).

## Decisions

1. **Conflict detection first.** This phase reports every clash before anything is automatic. Staff see conflicts and fix them.
2. **Zero false negatives** is the target: every real overlap is reported. A false positive (a reported clash that is not one) is acceptable and logged for review.
3. **Rules are data**, stored per camp and checked on every booking change, not hard-coded.
4. **Time zones**: bookings use the camp's time zone; daylight-saving changes are tested.

5. **Owner and admins set camp rules.** Staff can read the rules but not change them.
6. **Equipment is an inventory.** An item is a pool with a quantity (for example, 12 canoes). A booking takes a quantity. A conflict is a moment when the bookings for a pool need more units than the pool has. Units out of service (maintenance, damage) are not in this phase.

## Acceptance criteria

- Staff can book a resource for a session or time block; overlaps are shown immediately with the clashing booking named.
- A conflict report lists every clash for a date range, grouped by resource and by staff member.
- Camp rules (working hours, rest periods, opening hours) are set per camp and applied to every booking.
- A booking that breaks a rule is saved only with a reason, and the reason is recorded.

## Exit tests (must pass in CI before the phase is done)

- Overlap: sessions that touch, nest, cross midnight, or span a daylight-saving change are detected correctly (table-driven tests).
- Completeness: a generated set of random bookings is checked against a brute-force overlap checker; zero misses.
- Rules: each rule type has tests for the boundary value (exactly at the limit is allowed, one over is reported).
- Concurrency: two bookings of the same resource submitted together produce one saved booking and one reported conflict.

## Not in this phase

Automatic scheduling, optimisation of staff rotas, payroll, shift-swapping by staff.

## Open for review

- The first version's rule types are working hours, rest periods and opening hours. Confirm the list before the rules slice starts.
- Units out of service (maintenance, damage) come after this phase's inventory model.
