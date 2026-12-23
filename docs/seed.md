# Sample data

Buxa has two seeds, for a fictional summer camp such as **Camp Birchwood**: the camp data and the staff boards. Neither is real data. Never seed real people, real families or real accounts with either one.

## What each seed creates

**Database seed (`npm run seed:mock`)**, for the local Postgres database:

- the camp itself (`Camp Birchwood`, slug `camp-birchwood`), with four fictional staff accounts as members (owner, admin, staff, viewer)
- twelve families: guardians with households, pickup permissions and membership state, and their campers (birth dates, season passes, some lapsed or revoked)
- adults without a household: instructors, an organiser, admin staff and one participant
- season-pass memberships and badges (credentials) for campers and guardians, through the app's services, so the audit log records them
- a handful of check-ins: children and adults on site now, one child collected earlier today, and one closed visit from yesterday

- two sessions (the app's Session, a date range): `Summer Session` (starts 30 days after the seed runs, six weeks, public) and `Art Session` (starts 7 days after, eight days, not public). The dates move with the day the seed runs, so they stay current
- three classes across them, each with its own name, ages (10 to 16), camp size, location and UTC times:
  - `Swim Stars` in Summer Session, camp size 2, with two campers enrolled and a third waitlisted
  - `Trail Explorers` in Summer Session, camp size 6, with three campers enrolled
  - `Watercolour Basics` in the Art Session, camp size 8, with two campers enrolled and the teacher assigned
- one teacher: `Tess Harrow`, `teacher.demo@example.test`, with the teacher role and assigned to `Watercolour Basics`. The account cannot sign in

It creates no tasks and no tickets. It creates no registrations, seat holds, or form answers. The owner is created with the camp. The admin, staff and viewer memberships are inserted straight into the membership table, because there is no invite flow yet. The teacher's membership is inserted the same way.

**The developer account** is made an owner of Camp Birchwood, so the camp shows in your own list. The account is chosen in this order:

1. `SEED_OWNER_EMAIL`, if it is set. Put it in `apps/web/.env.local`, which is not committed. The account with that email must have signed in once, or the seed stops and says so.
2. Otherwise, the one account in the database whose email is not fictional (not `example.com` or `example.test`). If there are no such accounts, or more than one, nothing is chosen and the seed says so. The seed does not guess between them.

The seed prints which email it used and where it came from. It never prints a password, and there are none to print.

**Staff boards (`npm run seed:boards`)**, in the database: mock projects and tasks in an existing camp, written through the same service the screens use. Pass `--camp=<slug>` when there is more than one camp. `npm run seed:boards:reset` deletes only the rows this seed created. It reads `DATABASE_URL` and `MIGRATION_DATABASE_URL`, and refuses a database that is not on this machine unless you pass `--allow-non-development`.

## Sample persona accounts (later)

There are no browser-only accounts and no shared demo password. Sample accounts for each persona (director, registrar, operations, and so on) will come from a later seed step that creates real Supabase accounts, so they sign in like anyone else. That step is not built yet.

## Running the database seed

Point `DATABASE_URL` at the local database (see `docker-compose.yml`), then:

```sh
npm run seed:mock     # idempotent: leaves the roster alone if the camp already has people
npm run seed:reset    # deletes the camp's people and seeds them again
```

The sessions, classes, teacher, enrolments and developer owner are found by stable names (a session's name, a class's name inside its session, the teacher's email) and created only if missing. Running the seed twice creates nothing the second time, and the report shows the same totals. `SEED_OWNER_EMAIL` is read on every run, so you can add it later and run the seed again to make that account an owner.

`seed:reset` first prints what it will delete (people, households, memberships, badges and check-ins for the camp), then asks you to type `RESET`. The camp row, its members and the audit log are kept. In a run without a terminal, the reset is refused unless you add `--yes`:

```sh
npm run seed:reset -- --yes
```

Both commands refuse any database that is not on localhost (`localhost`, `127.0.0.1` or `::1`), including one named in a `host=` query parameter. They never print the connection string.

The flag `--reset` on `seed:mock` does the same as `seed:reset`.

## Rules for sample data

- Names, emails and addresses are invented. Emails use the reserved `example.com` domain.
- Each seed has one source. Do not copy their data into other files.
- Do not seed real people, real accounts or real payment or health details, and do not use real credentials.
