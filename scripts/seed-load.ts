/*
 * A large mock camp for load testing: about 10,000 people with their households, logins, sessions, classes, enrolments,
 * instructors, attendance and project boards. Every name and address is made up, and it only runs against a local database.
 *
 *   npm run seed:load -- --owner <your login email or user id>    (replaces the camp if it is already there)
 *   npm run seed:load -- --reset            removes the camp and its mock logins
 *
 * It writes SQL directly as the database owner, so row-level security is not exercised here; the database's own checks and
 * triggers (capacity, timetable overlap) still run.
 */
import pg from 'pg';
import { assertLocalDatabase } from './seed-mock/guard';

const SLUG = 'load-test-camp';
const CAMP = 'Load Test Camp';
const EMAIL_DOMAIN = 'load.example.test';
const TZ = 'Australia/Sydney';

/** People are numbered; each role owns a range of numbers. */
const CAMPERS = 6000;
const GUARDIANS = 3500;
const INSTRUCTORS = 300;
const PARTICIPANTS = 150;
const ADMINS = 40;
const ORGANIZERS = 10;
const HOUSEHOLDS = CAMPERS / 2;
const GUARDIAN_LOGINS = 500;

const FIRST_GUARDIAN = CAMPERS + 1;
const FIRST_INSTRUCTOR = CAMPERS + GUARDIANS + 1;
const FIRST_PARTICIPANT = FIRST_INSTRUCTOR + INSTRUCTORS;
const FIRST_ADMIN = FIRST_PARTICIPANT + PARTICIPANTS;
const FIRST_ORGANIZER = FIRST_ADMIN + ADMINS;
const TOTAL = FIRST_ORGANIZER + ORGANIZERS - 1;

/** Two-week sessions, in weeks from this week's Monday: three past, the current one and two upcoming. */
const SESSION_WEEKS = [-6, -4, -2, 0, 2, 4];
const CLASSES_PER_SESSION = 20;
const CLASS_CAPACITY = 110;
/** The first classes of each session are smaller than their demand, so they have a waitlist. */
const FULL_CLASSES = 2;
const FULL_CAPACITY = 90;
const BOARDS = 8;
const TASKS_PER_BOARD = 150;

const FIRST_NAMES =
  `Ava Noah Mia Liam Zoe Owen Isla Ethan Ruby Lucas Chloe Mason Ivy Leo Grace Hugo Nina Arlo Elsie Felix Freya Jude Luna
Ollie Maya Theo Willow Jasper Hazel Finn Clara Kai Poppy Ezra Violet Remy Stella Nico Daisy Rory`.split(/\s+/);
const LAST_NAMES =
  `Abbott Bennett Carver Dalton Ellery Fairbanks Garnet Hollis Ingram Jardine Kestrel Lockwood Marlowe Norwood Okafor
Pemberton Quill Ramsey Sinclair Thatcher Underhill Vance Whitlock Xavier Yardley Zeller Ashby Birch Calloway Devlin`.split(
    /\s+/,
  );

async function reset(db: pg.Client): Promise<void> {
  await db.query('DELETE FROM orgs WHERE slug = $1', [SLUG]);
  await db.query('DELETE FROM users WHERE email LIKE $1', [`%@${EMAIL_DOMAIN}`]);
}

async function seed(db: pg.Client, owner: string): Promise<void> {
  const found = await db.query<{ id: string; email: string; first_name: string; last_name: string | null }>(
    'SELECT id, email, first_name, last_name FROM users WHERE id::text = $1 OR email = lower($1)',
    [owner],
  );
  const me = found.rows[0];
  if (!me) {
    throw new Error(`No user "${owner}". Sign in to the app once, then pass your email or user id.`);
  }

  const org = await db.query<{ id: string }>(
    'INSERT INTO orgs (name, slug, timezone) VALUES ($1, $2, $3) RETURNING id',
    [CAMP, SLUG, TZ],
  );
  const orgId = org.rows[0].id;
  const run = (sql: string, ...params: unknown[]) => db.query(sql, [orgId, ...params]);

  // One row per person, with the ids every later step joins on.
  await db.query(
    `CREATE TEMP TABLE lp ON COMMIT DROP AS
     SELECT i, gen_random_uuid() AS id, gen_random_uuid() AS user_id,
            ($2::text[])[1 + i % cardinality($2::text[])] AS given,
            -- A different name for everyone: once each first name has had each surname, surnames become double-barrelled.
            ($3::text[])[1 + (i / cardinality($2::text[])) % cardinality($3::text[])]
              || CASE WHEN i >= cardinality($2::text[]) * cardinality($3::text[])
                      THEN '-' || ($3::text[])[1 + (i / cardinality($2::text[]) + i / (cardinality($2::text[]) * cardinality($3::text[]))) % cardinality($3::text[])]
                      ELSE '' END AS family,
            CASE WHEN i <= $4 THEN (current_date - interval '5 years' - (i % 3300) * interval '1 day')::date
                 ELSE (current_date - interval '22 years' - (i % 13000) * interval '1 day')::date END AS born
       FROM generate_series(1, $1) AS i`,
    [TOTAL, FIRST_NAMES, LAST_NAMES, CAMPERS],
  );
  // Who can sign in, and at what level (the logins have no identity-provider id, so nobody can actually use them).
  await db.query(
    `CREATE TEMP TABLE ll ON COMMIT DROP AS
     SELECT i, user_id, id AS person_id, given, family,
            CASE WHEN i >= ${FIRST_ORGANIZER} THEN 'owner' WHEN i >= ${FIRST_ADMIN} THEN 'admin'
                 WHEN i >= ${FIRST_PARTICIPANT} THEN 'staff' ELSE 'viewer' END AS access
       FROM lp WHERE i >= ${FIRST_INSTRUCTOR} OR i BETWEEN ${FIRST_GUARDIAN} AND ${FIRST_GUARDIAN + GUARDIAN_LOGINS - 1}`,
  );
  await db.query(
    `INSERT INTO users (id, email, name, first_name, last_name)
     SELECT user_id, 'login' || i || '@${EMAIL_DOMAIN}', given || ' ' || family, given, family FROM ll`,
  );
  await run(`INSERT INTO org_members (org_id, user_id, role) SELECT $1::uuid, user_id, access::org_role FROM ll`);
  await run(`INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'owner')`, me.id);

  await run(
    `INSERT INTO people (id, org_id, given_name, family_name, date_of_birth, email, phone, user_id,
                         emergency_contact_name, emergency_contact_phone, emergency_contact_relationship)
     SELECT p.id, $1, p.given, p.family, p.born,
            CASE WHEN p.i > ${CAMPERS} THEN 'person' || p.i || '@${EMAIL_DOMAIN}' END,
            '0400 ' || lpad(p.i::text, 6, '0'), l.user_id,
            CASE WHEN p.i <= ${CAMPERS} THEN 'Sam ' || p.family END,
            CASE WHEN p.i <= ${CAMPERS} THEN '0411 ' || lpad(p.i::text, 6, '0') END,
            CASE WHEN p.i <= ${CAMPERS} THEN 'Parent' END
       FROM lp p LEFT JOIN ll l ON l.i = p.i`,
  );
  await run(
    `INSERT INTO person_roles (org_id, person_id, role)
     SELECT $1::uuid, id, CASE WHEN i <= ${CAMPERS} THEN 'camper' WHEN i < ${FIRST_INSTRUCTOR} THEN 'guardian'
                         WHEN i < ${FIRST_PARTICIPANT} THEN 'instructor' WHEN i < ${FIRST_ADMIN} THEN 'participant'
                         WHEN i < ${FIRST_ORGANIZER} THEN 'admin_staff' ELSE 'organizer' END FROM lp
     UNION ALL
     SELECT $1::uuid, id, 'guardian' FROM lp WHERE i >= ${FIRST_INSTRUCTOR} AND i % 10 = 0`,
  );

  // Households: two campers and a parent each; the first 500 have a second parent.
  await db.query(
    `CREATE TEMP TABLE lh ON COMMIT DROP AS SELECT h, gen_random_uuid() AS id FROM generate_series(1, ${HOUSEHOLDS}) AS h`,
  );
  await run(
    `INSERT INTO households (id, org_id, name)
     SELECT lh.id, $1, p.family || ' household ' || lh.h FROM lh JOIN lp p ON p.i = ${CAMPERS} + lh.h`,
  );
  await run(
    `INSERT INTO household_members (org_id, household_id, person_id, relationship, is_guardian, can_pickup)
     SELECT $1::uuid, lh.id, p.id, m.relationship, m.guardian, m.pickup
       FROM lh
       CROSS JOIN LATERAL (VALUES
         (2 * lh.h - 1, 'Child', false, false), (2 * lh.h, 'Child', false, false),
         (${CAMPERS} + lh.h, 'Parent', true, true),
         (CASE WHEN lh.h <= ${GUARDIANS - HOUSEHOLDS} THEN ${CAMPERS + HOUSEHOLDS} + lh.h END, 'Parent', true, false)
       ) AS m(i, relationship, guardian, pickup)
       JOIN lp p ON p.i = m.i`,
  );
  await run(`INSERT INTO guardian_logins (org_id, user_id, person_id)
             SELECT $1::uuid, user_id, person_id FROM ll WHERE i < ${FIRST_INSTRUCTOR}`);

  // Your own record: organizer, instructor and parent of two, so every portal can be tried in this camp.
  const self = await run(
    `INSERT INTO people (org_id, given_name, family_name, date_of_birth, phone, user_id)
     VALUES ($1, $2, $3, '1990-01-01', '0400 000000', $4) RETURNING id`,
    me.first_name,
    me.last_name ?? 'Tester',
    me.id,
  );
  const selfId = (self.rows[0] as { id: string }).id;
  await run(
    `INSERT INTO person_roles (org_id, person_id, role) SELECT $1::uuid, $2, unnest(ARRAY['organizer', 'instructor', 'guardian'])`,
    selfId,
  );
  const home = await run(`INSERT INTO households (org_id, name) VALUES ($1, 'Your test household') RETURNING id`);
  const homeId = (home.rows[0] as { id: string }).id;
  await run(
    `WITH kids AS (
       INSERT INTO people (org_id, given_name, family_name, date_of_birth, phone)
       SELECT $1::uuid, name, 'Tester', current_date - interval '9 years', '0400 000001' FROM unnest(ARRAY['Robin', 'Sky']) AS name
       RETURNING id),
     roles AS (INSERT INTO person_roles (org_id, person_id, role) SELECT $1::uuid, id, 'camper' FROM kids)
     INSERT INTO household_members (org_id, household_id, person_id, relationship, is_guardian, can_pickup)
     SELECT $1::uuid, $2::uuid, id, 'Child', false, false FROM kids
     UNION ALL SELECT $1::uuid, $2::uuid, $3::uuid, 'Parent', true, true`,
    homeId,
    selfId,
  );
  await run(`INSERT INTO guardian_logins (org_id, user_id, person_id) VALUES ($1, $2, $3)`, me.id, selfId);

  // Sessions, their classes, and each class's weekday meetings over the two weeks.
  await db.query(
    `CREATE TEMP TABLE ls ON COMMIT DROP AS
     SELECT s::int, gen_random_uuid() AS id, date_trunc('week', current_date)::date + w * 7 AS first_day
       FROM unnest($1::int[]) WITH ORDINALITY AS t(w, s)`,
    [SESSION_WEEKS],
  );
  await run(
    `INSERT INTO sessions (id, org_id, name, description, age_min, age_max, default_capacity, ratio_campers,
                           ratio_instructors, starts_on, ends_on, is_public, status, price_minor, price_currency)
     SELECT id, $1, 'Load session ' || s, 'Mock session for load testing', 5, 14, ${CLASS_CAPACITY}, 15, 1,
            first_day, first_day + 11, true, 'live', 25000, 'AUD' FROM ls`,
  );
  await db.query(
    `CREATE TEMP TABLE lc ON COMMIT DROP AS
     SELECT (ls.s - 1) * ${CLASSES_PER_SESSION} + n AS c, ls.s, n, gen_random_uuid() AS id, ls.id AS session_id, ls.first_day,
            (ARRAY['Archery', 'Kayaking', 'Pottery', 'Coding', 'Climbing', 'Drama', 'Gardening', 'Orienteering', 'Robotics', 'Painting'])
              [1 + (n - 1) % 10] || ' ' || n AS name,
            'Room ' || n AS location, 9 + 2 * ((n - 1) % 4) AS hour,
            CASE WHEN n <= ${FULL_CLASSES} THEN ${FULL_CAPACITY} ELSE ${CLASS_CAPACITY} END AS capacity
       FROM ls CROSS JOIN generate_series(1, ${CLASSES_PER_SESSION}) AS n`,
  );
  await run(
    `INSERT INTO classes (id, org_id, session_id, name, age_min, age_max, capacity, location, weekdays,
                          series_starts_at, series_ends_at)
     SELECT id, $1, session_id, name, 5, 14, capacity, location, ARRAY[1, 2, 3, 4, 5]::smallint[],
            (first_day + make_time(hour, 0, 0)) AT TIME ZONE '${TZ}',
            (first_day + 11 + make_time(hour + 1, 30, 0)) AT TIME ZONE '${TZ}' FROM lc`,
  );
  await db.query(
    `CREATE TEMP TABLE lm ON COMMIT DROP AS
     SELECT lc.c, lc.s, d, gen_random_uuid() AS id, lc.id AS class_id, lc.session_id, lc.location, lc.capacity, lc.name,
            (lc.first_day + d + make_time(lc.hour, 0, 0)) AT TIME ZONE '${TZ}' AS starts_at
       FROM lc CROSS JOIN unnest(ARRAY[0, 1, 2, 3, 4, 7, 8, 9, 10, 11]) AS d`,
  );
  await run(
    `INSERT INTO class_meetings (id, org_id, session_id, class_id, name, age_min, age_max, starts_at, ends_at, location, capacity)
     SELECT id, $1, session_id, class_id, name, 5, 14, starts_at, starts_at + interval '90 minutes', location, capacity FROM lm`,
  );
  await run(
    `INSERT INTO session_instructors (org_id, class_meeting_id, person_id)
     SELECT $1::uuid, lm.id, p.id FROM lm CROSS JOIN generate_series(0, 1) AS extra
       JOIN lp p ON p.i = ${FIRST_INSTRUCTOR} + ((lm.c - 1) * 2 + extra) % ${INSTRUCTORS}`,
  );
  await run(
    `INSERT INTO session_instructors (org_id, class_meeting_id, person_id)
     SELECT $1::uuid, id, $2::uuid FROM lm WHERE c % ${CLASSES_PER_SESSION} = 3`,
    selfId,
  );

  // Every camper takes one class in each of two sessions, which never share dates.
  await db.query(
    `CREATE TEMP TABLE le ON COMMIT DROP AS
     WITH picks AS (
       SELECT p.i, p.id AS person_id, lc.id AS class_id, lc.c, lc.capacity
         FROM lp p CROSS JOIN LATERAL (VALUES (p.i % 6), ((p.i + 3) % 6)) AS t(s0)
         JOIN lc ON lc.s = t.s0 + 1 AND lc.n = 1 + (p.i / 6) % ${CLASSES_PER_SESSION}
        WHERE p.i <= ${CAMPERS})
     SELECT person_id, class_id, c,
            CASE WHEN row_number() OVER (PARTITION BY class_id ORDER BY i) <= capacity THEN 'enrolled' ELSE 'waitlisted' END AS status
       FROM picks`,
  );
  await run(
    `INSERT INTO enrolments (org_id, class_meeting_id, class_id, person_id, status)
     SELECT $1::uuid, lm.id, le.class_id, le.person_id, le.status FROM le JOIN lm ON lm.class_id = le.class_id AND lm.d = 0`,
  );
  await run(
    `INSERT INTO enrolments (org_id, class_meeting_id, class_id, person_id, status)
     SELECT $1::uuid, lm.id, lm.class_id, m.person_id, 'enrolled'
       FROM household_members m JOIN lm ON lm.c = 3 * ${CLASSES_PER_SESSION} + 3 AND lm.d = 0
      WHERE m.org_id = $1 AND m.household_id = $2 AND NOT m.is_guardian`,
    homeId,
  );
  await run(
    `INSERT INTO memberships (org_id, person_id, plan, starts_on, ends_on, session_id)
     SELECT $1::uuid, e.person_id, 'Session pass', s.starts_on, s.ends_on, s.id
       FROM enrolments e JOIN class_meetings m ON m.id = e.class_meeting_id JOIN sessions s ON s.id = m.session_id
      WHERE e.org_id = $1 AND e.status = 'enrolled'`,
  );

  // Attendance: nine in ten turned up on past days, and about a third of today's campers are on site now.
  await run(
    `INSERT INTO check_ins (org_id, person_id, checked_in_at, checked_in_by, method, checked_out_at, checked_out_by, session_id)
     SELECT $1::uuid, le.person_id, lm.starts_at, $2::uuid, 'qr', lm.starts_at + interval '90 minutes', $2::uuid, lm.session_id
       FROM le JOIN lm ON lm.class_id = le.class_id
      WHERE le.status = 'enrolled' AND lm.starts_at::date < current_date AND abs(hashtext(le.person_id::text || lm.d)) % 10 < 9`,
    me.id,
  );
  await run(
    `INSERT INTO check_ins (org_id, person_id, checked_in_at, checked_in_by, method, session_id)
     SELECT $1::uuid, le.person_id, LEAST(lm.starts_at, now()), $2::uuid, 'qr', lm.session_id
       FROM le JOIN lm ON lm.class_id = le.class_id
      WHERE le.status = 'enrolled' AND (lm.starts_at AT TIME ZONE '${TZ}')::date = (now() AT TIME ZONE '${TZ}')::date
        AND abs(hashtext(le.person_id::text)) % 3 = 0`,
    me.id,
  );

  // Project boards, with the first 20 admins and organizers as members.
  await db.query(
    `CREATE TEMP TABLE lb ON COMMIT DROP AS SELECT b, gen_random_uuid() AS id FROM generate_series(1, ${BOARDS}) AS b`,
  );
  await run(
    `INSERT INTO boards (id, org_id, name, description, deadline, created_by)
     SELECT id, $1, 'Load project ' || b, 'Mock project for load testing', current_date + b * 14, $2::uuid FROM lb`,
    me.id,
  );
  await db.query(
    `CREATE TEMP TABLE lk ON COMMIT DROP AS
     SELECT lb.b, lb.id AS board_id, gen_random_uuid() AS id, k.name, k.kind, k.position
       FROM lb CROSS JOIN (VALUES ('To do', 'open', 0), ('In progress', 'active', 1), ('Done', 'done', 2)) AS k(name, kind, position)`,
  );
  await run(
    `INSERT INTO board_columns (id, org_id, board_id, name, kind, position)
     SELECT id, $1, board_id, name, kind, position FROM lk`,
  );
  await run(
    `INSERT INTO project_members (org_id, board_id, person_id, role, added_by, access)
     SELECT $1::uuid, lb.id, $2::uuid, 'creator', $2::uuid, 'edit' FROM lb
     UNION ALL
     SELECT $1::uuid, lb.id, ll.user_id, 'member', $2::uuid, 'edit' FROM lb
       CROSS JOIN (SELECT user_id FROM ll WHERE i >= ${FIRST_ADMIN} ORDER BY i LIMIT 20) AS ll`,
    me.id,
  );
  await run(
    `INSERT INTO tasks (org_id, board_id, column_id, title, description, priority, assignee_id, start_on, due_on, position,
                        completed_at, created_by)
     SELECT $1::uuid, lk.board_id, lk.id, 'Task ' || n || ' for project ' || lk.b, 'Mock task description.',
            (ARRAY['low', 'medium', 'high', 'critical'])[1 + n % 4],
            CASE WHEN n % 20 = 0 THEN $2::uuid ELSE ll.user_id END,
            current_date - 10, current_date + n % 30 - 7, n,
            CASE WHEN lk.kind = 'done' THEN now() END, $2::uuid
       FROM lk
       JOIN generate_series(1, ${TASKS_PER_BOARD}) AS n ON lk.position = n % 3
       JOIN ll ON ll.i = ${FIRST_ADMIN} + n % 20`,
    me.id,
  );
}

const COUNTS = [
  'people',
  'org_members',
  'households',
  'sessions',
  'classes',
  'class_meetings',
  'enrolments',
  'check_ins',
  'boards',
  'tasks',
];

async function main(): Promise<void> {
  const url = process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;
  assertLocalDatabase(url);
  const args = process.argv.slice(2);
  const owner = args[args.indexOf('--owner') + 1];
  const resetOnly = args.includes('--reset');
  if (!resetOnly && (!args.includes('--owner') || !owner)) {
    throw new Error('Pass --owner <your login email or user id>, or --reset to remove the load camp.');
  }

  const db = new pg.Client({ connectionString: url });
  await db.connect();
  try {
    await db.query('BEGIN');
    // A second run replaces the camp, in the same transaction, so a failed seed leaves the old one in place.
    await reset(db);
    if (!resetOnly) {
      await seed(db, owner);
    }
    await db.query('COMMIT');
    if (resetOnly) {
      console.log(`Removed ${CAMP}.`);

      return;
    }
    // The planner needs fresh statistics, or the first page loads are timed against stale ones.
    await db.query('ANALYZE');
    for (const table of COUNTS) {
      const { rows } = await db.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM ${table} WHERE org_id = (SELECT id FROM orgs WHERE slug = $1)`,
        [SLUG],
      );
      console.log(`${table}: ${rows[0].n}`);
    }
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally {
    await db.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
