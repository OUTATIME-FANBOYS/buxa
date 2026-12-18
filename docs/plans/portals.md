# Portals: one login, a home per role

Status: plan, agreed in principle. Built in order below. Phase 5 (staff board) and the parent portal are the first users of this model.

## Principle

- **Access decides what data a person can reach.** It is the camp-level access level in `org_members.role` (owner, admin, staff, viewer), and the database enforces it. See `docs/ROLES.md`.
- **Person roles decide which home and navigation a person sees.** A person role never grants access (ROLES.md rule 1).
- **A home is a landing page and a navigation preset inside the existing shell.** It is not a new app or a new login. The only exception is the family area (`/parent`), because a guardian may have no camp access at all.
- **One login per person.** A person with several roles gets the home that fits their access, and can switch between homes they qualify for.

## Decisions

| #   | Decision                                                                                                                          | Source                                |
| --- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| P1  | Instructor is called **Teacher** in the app. The role key stays `instructor`.                                                     | Owner, this plan                      |
| P2  | Organizer is an admin-level view: an organizer uses the camp (admin) home, with planning items first. No separate organizer area. | Owner, this plan                      |
| P3  | A volunteer (role `participant`) sees their **shifts**, their **own check-ins**, and **their groups**.                            | Owner, this plan                      |
| P4  | Logins come from invites that carry the access level and the person roles.                                                        | Recommendation, accepted in principle |
| P5  | Campers under 18 get no login. Student volunteers (`camper` + `participant`) use the volunteer home.                              | ROLES.md, owner                       |
| P6  | Homes reuse the camp shell and its navigation filter (`teachingOnly` and similar), not copies of pages.                           | Recommendation                        |

## Homes

| Home      | Who                            | Lands on      | Navigation                                                |
| --------- | ------------------------------ | ------------- | --------------------------------------------------------- |
| Camp      | owner, admin, staff, organizer | Camp home     | Full camp navigation, planning items first for organizers |
| Teacher   | instructor (teaching access)   | My classes    | Teaching items only (`teachingOnly`)                      |
| Volunteer | participant                    | Shifts        | Shifts, My check-ins, My groups                           |
| Family    | guardian, no camp access       | Your children | Family area at `/parent` (exists)                         |

## Resolver rules

Run after sign-in, and again when a person switches camps.

1. A guardian link → Family qualifies (it is the landing home when nothing else qualifies).
2. Camp access at staff level or above → Camp qualifies, and is the landing home unless the person prefers another home they qualify for.
3. Teaching role → Teacher qualifies.
4. Volunteer role → Volunteer qualifies (while the volunteer home is live).
5. Several qualifying homes and no preference → the highest in the table above, then the person can switch (P3).

The existing guardian redirect in the camp home is the first rule. It moves into the resolver.

## Build order

1. **Home resolver.** One function, tested as a pure rule, used by sign-in and the camp home. Reuses the guardian redirect. **Built** in commit `db000264`.
2. **Teacher home.** Lands on My classes with the teaching navigation. Reuses existing pages and `teachingOnly` items. **Built** in commit `6c7caa09`.
3. **Organizer.** A navigation preset on the camp home. No new pages.
4. **Volunteer home.** Blocked on the decisions below.

## Build log

### Step 1: home resolver (built in `db000264`)

- Pure resolver: `libs/domain/src/homes/resolveHome.ts`. `resolveHome(facts, volunteerLive?)` returns one `Home`. `qualifyingHomes` returns the homes that qualify, in table order. Tests: `libs/domain/test/homes.test.ts` (one case per rule, the tie-break and preference).
- Facts loader and landing: `layers/server/src/composers/shared/home/landingPath.ts`. `landingPath(session)` is the one place that decides where a signed-in person lands. Used by sign-in (`composers/shared/auth/signIn.ts`, and the sign-in page when already signed in) and the camp home (`apps/web/app/(app)/camp/(work)/page.tsx`).
- An explicit `next` (an invite or parent link) still wins. `explicitNext` in `layers/shared/src/invites/invitePath.ts` returns it or null; `safeNext` keeps its old meaning for the form.

### Step 2: teacher home (built in `6c7caa09`)

- A teacher lands on My classes (`ROUTES.myClasses`, the existing page). `landingPath` sends a `teacher` home there only when the camp the person is working in is in the teaching view (`teachingViewOf`). Otherwise they land on the camp home. Sign-in and the camp home both use it.
- The role label is `Teacher` (`libs/domain/src/roles/roles.ts`). The key `instructor` is unchanged. Visible text that names the role is changed too: the class table heading and empty text, the session summary note, the class instructor picker, the invite heading, and the People subtitle. Code names, CSS classes, AI tool descriptions and comments keep "instructor".
- Tests: `layers/server/src/composers/shared/home/__tests__/landingPath.test.ts` (teacher routing, the mixed-camp cases), `layers/server/src/composers/shared/auth/__tests__/signIn.test.ts`, and the existing `layers/shared/src/camp/__tests__/teacherNav.test.ts`.

### Decisions made while building step 2 (not in the plan; the owner should confirm)

- **D10. The teaching sidebar is unchanged.** The plan and the step brief say the teacher navigation shows only teaching items (`teachingOnly`). The existing `teacherNav.test.ts` already defines the teaching sidebar as Home, Sessions, My classes and On site, and only My classes is `teachingOnly`. Removing Home, Sessions and On site would change a tested decision, so I did not. The owner should say whether the teacher sidebar is My classes alone.
- **D11. Mixed camps.** A person with teacher access in one camp and viewer access (no teaching) in another lands on My classes only when the selected camp is one they teach in. The resolver itself is person-level (rule 2 applies across camps).

### Decisions made while building step 1 (not in the plan; the owner should confirm)

- **D1. The guardian redirect is not on this branch.** The plan says the camp home has a guardian redirect to replace. On `origin/Phase5` there is none: `camp/(work)/page.tsx`, `camp/(work)/layout.tsx` and `account/layout.tsx` do not redirect guardians. It exists only on `origin/v0.5/feat/parent-portal-ui` (commit `1389d116`, not merged into Phase5). Step 1 adds the family rule to the resolver and uses it in the camp home instead of copying that branch. The parent-portal-ui branch is not merged or touched.
- **D2. No qualifying home returns `camp`.** The resolver always returns a `Home`. A person with no qualifying home lands on the camp home, the page everyone used before.
- **D3. Volunteer is reserved.** `VOLUNTEER_HOME_LIVE` is `false`, so `volunteer` never comes out of the default call. A participant with no staff-level access therefore lands on camp. The flag is a parameter so tests can cover the volunteer tie-break.
- **D4. Preference store (now built, see P3).** The chosen home is kept in the `buxa-home` cookie (HttpOnly, SameSite=Lax, one year). The loader reads it and passes it as `preferred`; the resolver uses it only while the home still qualifies.
- **D5. Person roles read so far: `instructor` only.** The loader reads the existing `isInstructorIn` query. No new query was added (so no DB test). Other person roles are not loaded. This does not change any decision today, because the rules use the access level, the instructor role and the guardian link.
- **D6. Reading the rules.** "Staff-level" means staff, admin or owner in any camp. "No camp access" means no openable camp at all. "No staff-level access" means no camp at staff level. So a guardian with viewer access in a camp is not a family case and lands on camp. An organizer with viewer access does not qualify for camp under rule 2 as written.
- **D7. The teacher home lands on camp in step 1.** The resolver already returns `teacher`. Step 1 does not route it, so teachers still land on camp until step 2.
- **D8. Camp switching is not wired.** The plan says the resolver runs again on a camp switch. The camp switcher is unchanged in this step, and no control was added.
- **D9. Sign-up is not changed.** After sign-up a guardian reaches `/camp`, and the camp home sends them to the family area through the resolver.

## Open decisions (volunteer)

- **Groups.** ROLES.md rule 5 says participants are not placed in groups. So "their groups" must mean either groups they are placed in as campers (student volunteers), or a new group membership for volunteers. The owner needs to choose.
- **Shifts.** There is no shift model. A shift needs a session, a start and end time, a place, and a list of volunteers. Recommendation: a `shifts` table scoped to a session, with volunteer assignments, reusing the placement lock order and the same audit path. This needs its own migration and plan.
- **Check-ins.** Volunteers use the existing check-in records. No change expected.

## Non-goals

- No separate logins per home.
- No new access levels. Homes do not change what a person can do.
- No guardian or camper access through staff homes.

### Built after the owner's answers (P1, P2)

- **P1. Teacher sidebar is My classes alone.** `navFor` in `layers/shared/src/camp/navItems.ts` shows only `teachingOnly` items in the teaching view. Home, Sessions and On site are hidden for a teacher. Test: `layers/shared/src/camp/__tests__/teacherNav.test.ts`.
- **P2. A guardian with viewer access lands on family.** The family rule is a guardian link with no staff-level access in any camp (was: no camp access at all). Teacher still outranks family in the order, so a guardian who teaches goes to the teacher home. Test: `libs/domain/test/homes.test.ts`.
- **Not yet done:** the guardian redirect that lives on `v0.5/feat/parent-portal-ui` (D1). It comes out when that branch merges, so the resolver alone decides where people land.
- **P3. Portals are switchable.** Each home qualifies by its own role, and holding one never removes another: camp needs staff-level access; teacher needs the instructor role; volunteer needs the participant role (while live); family needs a guardian link. So a parent who also teaches, organizes or takes part has two portals and can switch in the profile menu. The no-choice default is unchanged (camp, teacher, volunteer, family), so a person with only a guardian link still lands on family, and an organizer who is also a parent lands on camp. The choice is stored in the `buxa-home` cookie. `switchHomeAction` checks on the server that the person qualifies, so a portal they do not qualify for changes nothing; the landing page still applies the portal flags and the tasks:read gate. Switching a portal never grants access: every page still checks permissions. `loadHomeSwitch` returns null when the person has one portal. Tests: `libs/domain/test/homes.test.ts`, `layers/server/src/composers/shared/home/__tests__/`, `apps/web/actions/__tests__/home.test.ts`.
