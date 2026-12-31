# Roles and permissions

This is the single reference for who someone is in Buxa and what they may do. The code, the database and the screens all use these keys and labels. Change this file first, then the code.

**Document status: proposal, v0.7.** The decisions below are proposed as the basis for v0.7.
**Implementation: not yet approved.**
**Production release: blocked** until all three reviews in the [release gate](#release-gate) are recorded.

The access model in the code today is described under [Current state](#current-state).

## Principles

1. **Permissions, not roles.** Every feature checks a **permission** (an action such as `attendance:record`). Nothing checks a role name directly.
2. **An access level is a preset.** It is a fixed set of permissions a camp can hand out.
3. **A grant adds one permission to one person**, for example a volunteer who may check people in. A grant can carry an end date.
4. **Every permission is granted with a scope**: which records it covers. A person's access is the union of their (permission, scope) pairs. A scope never widens another scope.
5. **Deny by default.** If a permission, scope, assignment or consent record is missing, access is denied.
6. **Enforced on the server.** Permissions are checked on every server request. Hiding a sidebar item or a button is never the control.
7. **Grants never override safeguards.** No grant overrides an age restriction, an expired assignment, or a mandatory safeguard.
8. **Every sensitive action is audited.** See [Audit](#audit).

A portal (admin, organizer, instructor, participant, guardian) is only the shell a person sees. It is chosen from their permissions, and it grants nothing on its own.

## Access levels

Four levels, highest first. Each person in a camp has one level.

> **Screen names today.** The access levels are `owner`, `admin`, `staff` and `viewer`. The top level is shown as **Organizer** on every screen, so it reads the same as the Organizer person role: Organizer, then Admin, in Team access and in Add person. Only the label changed; the stored key is still `owner`.

| Key           | Label       | Who                                                        | Summary                                                                                                       |
| ------------- | ----------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `admin`       | Admin       | Creates camps, runs one or more camps                      | Everything, including deleting the camp and sensitive data, team access, settings and the audit log           |
| `organizer`   | Organizer   | Manages one or more camps                                  | Runs operations and staff work. Cannot delete sensitive data (may archive and edit)                           |
| `instructor`  | Instructor  | Part-time or full-time teacher                             | Only their assigned classes, inside their access window. Check-in and check-out and roster as the class needs |
| `participant` | Participant | Volunteer (child or adult) or anyone with a small task set | Nothing by default. Access comes from grants                                                                  |

Family links are not access levels. A guardian reaches their children through a guardian link, and a camper is a person record. See [Combined portals and scope](#combined-portals-and-scope).

### Organizer access is granted individually

An existing staff member does not automatically become an organizer. Each person is mapped by their actual responsibilities, starting from the least privilege they need. Someone who only checks people in, views rosters, reads project boards or manages tasks becomes a `participant` with the matching grants.

### Admin and organizer include the instructor view

An admin or organizer can see classes, rosters and check-in without being an instructor. They do not need the `instructor` level to do so. The instructor rules (assigned classes only, access window, safe fields) apply only to the `instructor` level.

### Inviting people and sign-in access

Only admins and owners (`admin` and `owner` today) invite people to the camp. Staff do not.

Only admins and owners change the person roles of someone who can sign in (a camp login or a family login). A role such as instructor or participant limits what that login sees, so removing it widens access. Staff still add people, edit their details, and change the roles of people with no login. The server and the database both refuse.

### Deletes

Every delete action is admin only. An organizer can archive or edit, but cannot delete sensitive data (people, camper records, payments, the audit log).

### Creator of a camp

`created_by` records who created a camp. It is set once and is immutable. It grants nothing. Changing the camp's admins, or removing the original creator, does not change anyone's permissions automatically. A camp can have several admins.

## Combined portals and scope

A person has **one access level** plus **any number of family links** (guardian of one or more campers, camper). Their portals are the union of these, so a parent can also be an organizer, instructor or participant, and a camper can also be a participant. The Parent role and the household guardian mark go together: adding the role marks the person a guardian (unless "not a guardian" is chosen), and removing it ends the custody and pick-up.

### Scopes

| Scope              | Covers                                                                 | Given by                 |
| ------------------ | ---------------------------------------------------------------------- | ------------------------ |
| `camp`             | Everything in the camp that the permission allows                      | admin level or organizer |
| `assigned classes` | Only the classes the person is assigned to, inside their access window | instructor assignment    |
| `own children`     | Only the campers the person is guardian of                             | guardian link            |
| `own record`       | Only the person's own camper record                                    | camper link              |
| `desk`             | One check-in desk, on the days it is given                             | participant grant        |

Each action is checked for a (permission, scope) pair. Nothing is checked by portal name.

### Example: a parent who teaches

Maria is the guardian of Leo, a camper, and the instructor of the Art class. Sam and Ava are also in Art. Leo is also in Art.

| Data                                       | Access | Why                                                                 |
| ------------------------------------------ | ------ | ------------------------------------------------------------------- |
| Leo's full record, including medical notes | Yes    | `own children` scope (Leo is hers)                                  |
| Art class roster: Sam, Ava, Leo            | Yes    | `assigned classes` scope (Art is assigned to her), safe fields only |
| Sam's and Ava's full records               | No     | `assigned classes` covers safe fields only                          |
| Pottery class, which she does not teach    | No     | Not assigned to her                                                 |
| Another family's child's medical notes     | No     | Not her child, and not her class                                    |

Leo's record is visible through two scopes. The `own children` scope gives the full record, so the `assigned classes` scope adds nothing for him. Each pair is checked on its own.

### Example: a camper who helps at a desk

Aisha is 14, a camper, and helps at the lake check-in desk.

| Data                                              | Access | Why                                                                                     |
| ------------------------------------------------- | ------ | --------------------------------------------------------------------------------------- |
| Her own camper record                             | Yes    | `own record` scope                                                                      |
| Checking children in or out herself               | No     | Under 18: no independent check-in (see [Minors and volunteers](#minors-and-volunteers)) |
| Helping at the lake desk under an adult's account | Yes    | Supervised assistance. The adult holds the check-in and is responsible for it           |
| Any roster                                        | No     | No `participant.roster_view` grant                                                      |
| Other children's records                          | No     | No scope covers them                                                                    |

### Conflict of interest

A parent who is also an instructor or organizer may check in their own child. This is allowed. Every check-in records the person who did it and the portal they used, so the audit log shows it.

## Minors and volunteers

- **Age, volunteers:** a volunteer is 13 or older.
- **Consent:** anyone under 18 needs a consent record from a guardian before any grant is given. A grant without a consent record is denied.
- **Under 18, check-in:** no independent check-in or check-out in the initial release. A teenager may assist at a desk under an adult's account and direct supervision, without holding check-in permissions of their own.
- **Under 18, roster:** no roster access.
- **Campers who volunteer:** a camper may also be a participant. Their own record stays under the `own record` scope, and they get no access to other campers' records beyond what a grant gives.
- **Compliance:** data storage for minors must meet the rules that apply where the camp runs (for example COPPA in the US, state privacy law such as California's, and GDPR in the EU). See the [release gate](#release-gate).

### Login accounts for minors

- **Under 13:** a camper record and guardian-managed access are allowed. No independent login, so a child under 13 cannot authenticate or use the participant portal. A guardian or organizer manages their access.
- **13 to 17:** an optional individual login, with guardian consent and the safeguards in this section.
- **Adults:** a normal individual login.
- A guardian or organizer can administer a child's volunteer assignments.

A child who volunteers at a desk does not get access to the whole camp application. Their access is only the assignment they were given.

## Account model

Four things are kept separate. They are not interchangeable.

| Concept             | What it is                                                              |
| ------------------- | ----------------------------------------------------------------------- |
| Person record       | A human being in the camp's data (a camper, a guardian, a staff member) |
| Login account       | A way for a person to sign in. Not every person has one                 |
| Family relationship | A link between a guardian and a camper                                  |
| Access grant        | A permission given to a person, with a scope and optionally an end date |

## Permission matrix

What each level holds by default. Grants can add to `participant` and `instructor` (see [Grants](#grants)).

| Area                                  | admin | organizer | instructor               | participant |
| ------------------------------------- | :---: | :-------: | ------------------------ | ----------- |
| Create or delete a camp               |  yes  |    no     | no                       | no          |
| Camp settings, team access, audit log |  yes  |    no     | no                       | no          |
| Delete sensitive data                 |  yes  |    no     | no                       | no          |
| Sessions and classes: manage          |  yes  |    yes    | no                       | no          |
| Sessions and classes: view            |  all  |    all    | assigned classes only    | no          |
| Registration                          |  yes  |    yes    | no                       | no          |
| Camper records: edit                  |  yes  |    yes    | no                       | no          |
| Camper records: view                  |  all  |    all    | own campers, safe fields | no          |
| Check-in and check-out                |  all  |    all    | own campers, in window   | grant       |
| Class roster                          |  all  |    all    | own classes, in window   | grant       |
| Class attendance: mark                |  all  |    all    | own classes, on the day  | no          |
| Tasks and projects                    |  yes  |    yes    | no                       | grant       |
| Reports                               |  yes  |    yes    | no                       | no          |
| Own schedule and own classes          |  yes  |    yes    | yes                      | grant       |

"Safe fields" and "in window" are defined under [Instructor access window](#instructor-access-window) and [Camper records](#camper-records).

## Grants

A grant is a named permission given to one person, by an admin or an organizer. Keys follow `<level>.<capability>`, so the same word means the same thing everywhere.

| Key                         | Given to    | Allows                                         |
| --------------------------- | ----------- | ---------------------------------------------- |
| `instructor.check_in_out`   | instructor  | Check campers in and out of their own classes  |
| `participant.check_in_out`  | participant | Check people in and out (adult volunteer desk) |
| `participant.roster_view`   | participant | See the roster of the classes they are given   |
| `participant.projects_read` | participant | Read the project boards                        |

A grant may carry an end date, so a volunteer's access stops on its own when the volunteering ends.

Grants never override the rules above: the age restrictions, expired assignments and consent requirements apply to every grant.

## Instructor access window

An instructor's access is limited by dates. Each limit is checked on every request, and the effective access is the **intersection** of them.

1. **Person assignment:** the instructor's overall authorization. This is Team access "access ends".
2. **Class assignment:** which classes the instructor may access, with an optional start date and end date for each. The camp's local day decides, and a missing date means no limit on that side.

Outside its dates a class drops from the instructor's classes, and its roster and children are hidden. A class's working days are information only: they do not limit access.

An expired assignment stops granting access, but its records are kept. Nothing is deleted.

Admins and organizers are not limited this way.

## Camper records

- **Edit:** an admin, an organizer, or the camper's own guardian (through the family portal). No one else.
- **View, instructor:** only the safe fields in the allowlist below, for the instructor's own campers, in their window.
- **View, participant:** nothing, unless granted `participant.roster_view`, which shows names only.

### Safe fields for instructors

Instructors get an explicit allowlist, not a general view of the record. Field-level permissions enforce it. Hiding a whole screen is not the control.

| Information                     | Instructor access                                  |
| ------------------------------- | -------------------------------------------------- |
| Camper name and class           | Yes                                                |
| Emergency instructions          | Yes, when needed for safety                        |
| Relevant allergies              | Yes, when needed for safety                        |
| Medical conditions              | Only essential, approved safety information        |
| Medication details              | Only when necessary for an assigned responsibility |
| Medical history                 | No                                                 |
| Guardian contact information    | Only when required for an emergency                |
| Billing and payment information | No                                                 |
| Administrative notes            | No                                                 |

An emergency exception applies. Hiding medical information from instructors must not stop them from receiving what they need to respond to an emergency. The allowlist itself is reviewed by the camp's safeguarding and medical policy owners.

## Audit

Every sensitive action is recorded with:

- the **actor** (the user who acted)
- the **affected person**
- the **permission** and **scope** used
- the **timestamp**
- the **portal** used

Sensitive actions include check-in and check-out, access to medical information, grants, and changes to family relationships.

## Naming

The same word is used in the code, the database, the screens and this file. These are retired and must not appear again: `owner`, `staff`, `viewer`, `teacher`, `teaching view`, `admin_staff`.

| Today                                     | Becomes                                                              |
| ----------------------------------------- | -------------------------------------------------------------------- |
| access `owner`                            | `admin` (creator kept in `created_by`)                               |
| access `admin`                            | `admin`                                                              |
| access `staff`                            | `organizer` or `participant`, mapped individually                    |
| access `viewer`, with the instructor flag | `instructor`                                                         |
| access `viewer`, no instructor flag       | `participant`                                                        |
| person role `admin_staff`                 | Removed. Use the access level                                        |
| person role `organizer`                   | Removed. Use the access level                                        |
| person role `instructor`                  | Removed as a person role. Use the access level and class assignments |
| person role `participant`                 | Removed as a person role. Use the access level and grants            |
| option `teacher.check_in_out`             | `instructor.check_in_out`                                            |
| option `projects.read`                    | `participant.projects_read`                                          |
| "teaching view", `isTeachingView`         | `instructor` view, `isInstructor`                                    |

Person roles that remain are only the family relationships: `guardian` and `camper`. They describe family, not access.

## Migration

- User accounts are kept.
- Staff are mapped individually, starting from the least privilege they need.
- Each person's permissions before and after the change are compared. The migration is not complete until nobody gains access or loses something they need.
- Any migration that drops or replaces a constraint needs the `-- drop-approved:` line that `migration-drops.test.ts` checks for.
- No change is run against a shared or production database without the owner's go-ahead.

## Current state

For comparison, what the code does today:

- Access: `owner`, `admin`, `staff`, `viewer`. Teaching is a `viewer` with the instructor flag and two options.
- Person roles: `admin_staff`, `organizer`, `instructor`, `participant`, `guardian`, `camper`.
- Instructor reads (0005): the database shows an instructor only the campers enrolled in the classes they teach (with campers
  marked on those classes, co-instructors' names, their own record and children), and no registration answers or files. With
  `instructor.check_in_out` it also shows the guardians who may collect those campers. Row security cannot hide single columns,
  so the safe-fields allowlist below is still the server's job.
- Volunteers (#608): a `viewer` whose person holds `participant` (and not `instructor`) sees no records. An adult may check people in and
  out and see who is on site, without a grant; under 18 may not. `participant.check_in_out` is not built.
- Sidebar gating uses a portal (camp or instructor) and the actions each item requires (`layers/shared/src/camp/navItems.ts`). The family area has its own sidebar and uses a guardian link, not a role.

## Decisions

| #   | Question                    | Decision                                                                                                              |
| --- | --------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| 1   | Owner to admin              | Admin level, with an immutable `created_by` field. Permissions do not depend on who created the camp.                 |
| 2   | Staff to organizer          | Mapped individually, default to the least privilege needed. Some become participants with grants.                     |
| 3   | Instructor window           | Person-level dates, class-level assignments, optional class-level working days. Effective access is the intersection. |
| 4   | Safe fields for instructors | Explicit allowlist, reviewed by the safeguarding and medical policy owners. Emergency access is never blocked.        |
| 5   | Participant login           | Under 13: no independent login. 13 to 17: optional, with guardian consent. Adults: normal login.                      |
| 6   | Person roles                | Remove `admin_staff`, `organizer`, `instructor` and `participant` as person roles. Keep `guardian` and `camper`.      |
| 7   | Under-18 check-in           | No independent check-in in the initial release. Supervised assistance under an adult's account is allowed.            |
| 8   | Compliance review           | A release requirement. See the release gate.                                                                          |

## Release gate

No production launch involving children's personal information until all three sign-offs are recorded. Until then the gate is not satisfied, whatever the code state.

| Review                                       | Required role                           | Named reviewer |
| -------------------------------------------- | --------------------------------------- | -------------- |
| Privacy and regulatory compliance            | Qualified privacy or legal professional | TBD            |
| Child safeguarding and volunteer eligibility | Camp safeguarding lead                  | TBD            |
| Technical access controls and auditability   | Engineering or security lead            | TBD            |

Named reviewers stay TBD until formally assigned. Each sign-off is recorded with the reviewer's name, the date and the scope they reviewed.

The reviews cover:

- COPPA applicability in the US
- State privacy laws, including California where applicable
- GDPR applicability for European users
- Guardian consent and age verification
- Data retention and deletion
- Medical and sensitive information handling
- Access logs and incident response
- Data processing agreements with service providers

The safe-fields allowlist and the under-18 rules must be signed off by the safeguarding lead and the privacy review before implementation is considered production-ready.
