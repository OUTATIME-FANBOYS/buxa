# Roles and permissions

This is the single reference for who someone is in Buxa and what they may do. The code, the database and the screens all use these keys and labels. Change this file first, then the code.

**Status: proposal (v0.6).** Nothing here is implemented yet. It replaces the access model that is in the code today (see [Current state](#current-state)). Open questions are at the end.

## Principle

Every feature checks a **permission** (an action such as `attendance:record`). Nothing checks a role name directly.

- An **access level** is a named preset: a fixed set of permissions a camp can hand out.
- A **grant** adds one named permission to one person, for example a volunteer who may check people in.
- A person's permissions are the union of their access level and their grants, limited by any window or scope that applies to them.

A portal (admin, organizer, instructor, participant, guardian) is only the shell a person sees. It is chosen from their permissions, and it grants nothing on its own.

## Access levels

Four levels, highest first. Each person in a camp has one level.

| Key           | Label       | Who                                                        | Summary                                                                                                       |
| ------------- | ----------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `admin`       | Admin       | Creates camps, runs one or more camps                      | Everything, including deleting the camp and sensitive data, team access, settings and the audit log           |
| `organizer`   | Organizer   | Manages one or more camps                                  | Runs operations and staff work. Cannot delete sensitive data (may archive and edit)                           |
| `instructor`  | Instructor  | Part-time or full-time teacher                             | Only their assigned classes, inside their access window. Check-in and check-out and roster as the class needs |
| `participant` | Participant | Volunteer (child or adult) or anyone with a small task set | Nothing by default. Access comes from grants                                                                  |

Family portals are not access levels. A guardian reaches their children through a guardian link, and a camper is a person record with no camp access of their own.

### Admin and organizer include the instructor view

An admin or organizer can see classes, rosters and check-in without being an instructor. They do not need the `instructor` level to do so. The instructor rules (assigned classes only, access window) apply only to the `instructor` level.

### Deletes

Every delete action is admin only. An organizer can archive or edit, but cannot delete sensitive data (people, camper records, payments, the audit log).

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
| Tasks and projects                    |  yes  |    yes    | no                       | grant       |
| Reports                               |  yes  |    yes    | no                       | no          |
| Own schedule and own classes          |  yes  |    yes    | yes                      | grant       |

"Safe fields" and "in window" are defined under [Instructor access window](#instructor-access-window) and [Camper records](#camper-records).

## Grants

A grant is a named permission given to one person, by an admin or an organizer. Keys follow `<level>.<capability>`, so the same word means the same thing everywhere.

| Key                         | Given to    | Allows                                        |
| --------------------------- | ----------- | --------------------------------------------- |
| `instructor.check_in_out`   | instructor  | Check campers in and out of their own classes |
| `participant.check_in_out`  | participant | Check people in and out (volunteer desk)      |
| `participant.roster_view`   | participant | See the roster of the classes they are given  |
| `participant.projects_read` | participant | Read the project boards                       |

A grant may carry an end date, so a volunteer's access stops on its own when the volunteering ends.

## Instructor access window

An instructor's access is limited in three ways. Each one is checked on every request.

1. **Classes:** only the classes they are assigned to.
2. **Dates:** a start and end date on the person's assignment. Outside it they see nothing, and nothing is deleted.
3. **Days (optional):** for part-time instructors, the days of the week they work. Outside those days their check-in is refused.

Admins and organizers are not limited this way.

## Camper records

- **Edit:** an admin, an organizer, or the camper's own guardian (through the family portal). No one else.
- **View, instructor:** only the camper's name, class and safety notes the camp has marked as shared with instructors. Medical detail stays with admins and organizers.
- **View, participant:** nothing, unless granted `participant.roster_view`, which shows names only.

## Naming

The same word is used in the code, the database, the screens and this file. These are retired and must not appear again: `owner`, `staff`, `viewer`, `teacher`, `teaching view`, `admin_staff`.

| Today                                     | Becomes                                         |
| ----------------------------------------- | ----------------------------------------------- |
| access `owner`                            | `admin` (creator kept as a field, `created_by`) |
| access `admin`                            | `admin`                                         |
| access `staff`                            | `organizer`                                     |
| access `viewer`, with the instructor flag | `instructor`                                    |
| access `viewer`, no instructor flag       | `participant`                                   |
| person role `admin_staff`                 | `admin` or `organizer`, by access level         |
| person role `instructor`                  | `instructor`                                    |
| person role `participant`                 | `participant`                                   |
| option `teacher.check_in_out`             | `instructor.check_in_out`                       |
| option `projects.read`                    | `participant.projects_read`                     |
| "teaching view", `isTeachingView`         | `instructor` view, `isInstructor`               |

Person roles `guardian` and `camper` stay. They describe family, not access.

## Migration

- User accounts are kept.
- Each person's permissions before and after the change are compared. The migration is not complete until nobody gains access or loses something they need.
- Any migration that drops or replaces a constraint needs the `-- drop-approved:` line that `migration-drops.test.ts` checks for.
- No change is run against a shared or production database without the owner's go-ahead.

## Current state

For comparison, what the code does today:

- Access: `owner`, `admin`, `staff`, `viewer`. Teaching is a `viewer` with the instructor flag and two options.
- Person roles: `admin_staff`, `organizer`, `instructor`, `participant`, `guardian`, `camper`.
- Sidebar gating uses permissions and several special flags (`teachingOnly`, `hiddenWhenTeaching`, `projectAccess`, `checkInAccess`, `teacherCheckIn`). The flags are the part this proposal removes.

## Open questions

1. **Owner to admin:** is a separate `created_by` field enough to record who created a camp?
2. **Staff to organizer:** does every current staff member become an organizer, or do some need a narrower level?
3. **Instructor window:** set per person (start and end dates), per class or session, or both?
4. **Safe fields for instructors:** which safety notes (allergies, medical) may an instructor see for their own campers?
5. **Participant login:** do child volunteers get a login, or is their access managed by a guardian or organizer?
6. **Person roles:** should `admin_staff` and `organizer` stay as person roles for listing staff, or is the access level enough?
