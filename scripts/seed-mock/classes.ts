import type pg from 'pg';
import type { ClassInput } from '@buxa/contracts';
import type { Actor } from '@buxa/domain';
import type { Outcome } from '@buxa/server/classes/outcome';
import type { Repositories } from '@buxa/server/shared/repositories';
import type { Services } from '@buxa/server/shared/runtime';
import { fictionalAuthId } from './camp';
import { families } from './roster';

/**
 * Sessions, classes, a teacher, enrolments and the developer's owner membership for Camp Birchwood. Everything here is keyed by a
 * stable name (a session's name, a class's name inside its session, the teacher's email), so running the seed again finds these
 * rows and creates nothing twice. Campers are found by the names the roster gives them.
 */

/**
 * Sessions are planned in days from the day the seed runs, not as fixed calendar dates, so the sample stays current. `startsInDays`
 * counts from today and `lengthDays` counts the first and last day. Names are the keys the seed finds rows by, so they carry no year.
 */
export const SESSION_PLAN = [
  {
    name: 'Summer Session',
    description: 'Six weeks of swimming, trails and crafts for campers aged 10 to 16.',
    startsInDays: 30,
    lengthDays: 42,
    isPublic: true,
  },
  {
    name: 'Art Session',
    description: 'A short session in the studio: watercolour, sketching and a showing for families.',
    startsInDays: 7,
    lengthDays: 8,
    isPublic: false,
  },
] as const;

export interface CamperRef {
  givenName: string;
  familyName: string;
}

/**
 * A class is a time range inside a session, with its own name, ages, camp size and location. Its day and clock times are worked out
 * from the session's start by `resolveClassPlan`.
 */
export interface ClassPlan {
  session: (typeof SESSION_PLAN)[number]['name'];
  name: string;
  minAge: number;
  maxAge: number;
  capacity: number;
  location: string;
  /** The day of the session the class runs on, counting the session's first day as 0. */
  dayInSession: number;
  /** UTC clock times the class starts and ends, as `HH:MM`. */
  startTime: string;
  endTime: string;
  /** Campers enrolled, in order. A camper past the capacity is waitlisted. */
  campers: CamperRef[];
  /** The class has the teacher assigned. */
  hasTeacher: boolean;
}

export const CLASS_PLAN: readonly ClassPlan[] = [
  {
    session: 'Summer Session',
    name: 'Swim Stars',
    minAge: 10,
    maxAge: 16,
    // Small on purpose: the third camper below is waitlisted.
    capacity: 2,
    location: 'Lake Pier',
    dayInSession: 0,
    startTime: '09:00',
    endTime: '10:30',
    campers: [
      { givenName: 'Owen', familyName: 'Adeyemi' },
      { givenName: 'Mila', familyName: 'Adeyemi' },
      { givenName: 'Theo', familyName: 'Brandt' },
    ],
    hasTeacher: false,
  },
  {
    session: 'Summer Session',
    name: 'Trail Explorers',
    minAge: 10,
    maxAge: 16,
    capacity: 6,
    location: 'Forest Trail',
    dayInSession: 1,
    startTime: '13:00',
    endTime: '15:00',
    campers: [
      { givenName: 'Ada', familyName: 'Castillo' },
      { givenName: 'Sana', familyName: 'Gupta' },
      { givenName: 'Jonah', familyName: 'Ibarra' },
    ],
    hasTeacher: false,
  },
  {
    session: 'Art Session',
    name: 'Watercolour Basics',
    minAge: 10,
    maxAge: 16,
    capacity: 8,
    location: 'Studio 2',
    dayInSession: 2,
    startTime: '10:00',
    endTime: '12:00',
    campers: [
      { givenName: 'Eli', familyName: 'Gupta' },
      { givenName: 'Tara', familyName: 'Ibarra' },
    ],
    hasTeacher: true,
  },
];

/** A session with its dates worked out from the run day. */
export interface DatedSession {
  name: string;
  description: string;
  startsOn: string;
  endsOn: string;
  isPublic: boolean;
}

/** A class with its start and end instants worked out from the run day. */
export type DatedClass = Omit<ClassPlan, 'dayInSession' | 'startTime' | 'endTime'> & {
  startsAt: string;
  endsAt: string;
};

/** Adds whole days to a `YYYY-MM-DD` day. Done in UTC, so no daylight-saving change can move the date. */
function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** The sessions with their dates, counted from `now`'s UTC day (the camp's timezone is UTC). */
export function resolveSessionPlan(now: Date): DatedSession[] {
  const today = now.toISOString().slice(0, 10);

  return SESSION_PLAN.map(plan => {
    const startsOn = addDays(today, plan.startsInDays);

    return {
      name: plan.name,
      description: plan.description,
      startsOn,
      endsOn: addDays(startsOn, plan.lengthDays - 1),
      isPublic: plan.isPublic,
    };
  });
}

/** The classes with their start and end instants, counted from `now`. Each class runs on its session's day, at its UTC times. */
export function resolveClassPlan(now: Date): DatedClass[] {
  const sessions = resolveSessionPlan(now);

  return CLASS_PLAN.map(({ dayInSession, startTime, endTime, ...cls }) => {
    const session = sessions.find(s => s.name === cls.session);
    if (!session) {
      throw new Error(`No session ${cls.session} for class ${cls.name}.`);
    }
    const day = addDays(session.startsOn, dayInSession);

    return { ...cls, startsAt: `${day}T${startTime}:00Z`, endsAt: `${day}T${endTime}:00Z` };
  });
}

/** The fictional teacher. The email uses the reserved .test domain, and the account cannot sign in (no identity-provider id). */
export const TEACHER_PLAN = {
  givenName: 'Tess',
  familyName: 'Harrow',
  email: 'teacher.demo@example.test',
  // Required on a person (the baseline makes date of birth and phone NOT NULL).
  dateOfBirth: '1985-06-15',
  phone: '+1 555 0100',
} as const;

export interface ClassCounts {
  sessions: number;
  classes: number;
  teachers: number;
  teacherAssignments: number;
  enrolled: number;
  waitlisted: number;
}

/** What the run made, and the totals the seed's rows now add up to. Totals are the same on every run. */
export interface ClassSeedResult {
  /** The developer account made (or promoted to) owner, as the email the seed used; null when none was chosen. */
  ownerEmail: string | null;
  ownerSource: 'SEED_OWNER_EMAIL' | 'the only non-fictional account' | null;
  created: number;
  totals: ClassCounts;
}

const FICTIONAL_DOMAINS = ['example.com', 'example.test'] as const;

/** Fictional accounts use reserved domains. Anything else is a real account (or the developer's). */
export function isFictionalEmail(email: string): boolean {
  const domain = email.toLowerCase().split('@')[1] ?? '';

  return (FICTIONAL_DOMAINS as readonly string[]).includes(domain);
}

export type DeveloperPick = { kind: 'one'; email: string } | { kind: 'none' } | { kind: 'many'; count: number };

/**
 * Without SEED_OWNER_EMAIL, the developer is the one account that is not fictional. The local schema has no sign-in time, so
 * "most recent sign-in" cannot be used. Zero or several candidates is not guessed at.
 */
export function pickDeveloperOwner(accountEmails: readonly string[]): DeveloperPick {
  const real = accountEmails.filter(email => !isFictionalEmail(email));
  if (real.length === 0) {
    return { kind: 'none' };
  }
  if (real.length > 1) {
    return { kind: 'many', count: real.length };
  }

  return { kind: 'one', email: real[0] };
}

function unwrap<T>(outcome: Outcome<T>, what: string): T {
  if (!outcome.ok) {
    throw new Error(`${what}: ${outcome.failure.message}`);
  }

  return outcome.value;
}

/** The developer account, from SEED_OWNER_EMAIL when it is set (it must have signed in once), otherwise the one real account. */
async function developerAccount(
  pool: pg.Pool,
  envEmail: string | undefined,
): Promise<{ id: string; email: string; source: 'SEED_OWNER_EMAIL' | 'the only non-fictional account' } | null> {
  if (envEmail !== undefined) {
    const { rows } = await pool.query<{ id: string; email: string }>('SELECT id, email FROM users WHERE email = $1', [
      envEmail.toLowerCase(),
    ]);
    if (!rows[0]) {
      throw new Error(
        'SEED_OWNER_EMAIL names an account that has not signed in yet. Sign in once with it, then run the seed again.',
      );
    }

    return { ...rows[0], source: 'SEED_OWNER_EMAIL' };
  }
  const { rows } = await pool.query<{ id: string; email: string }>('SELECT id, email FROM users ORDER BY email');
  const pick = pickDeveloperOwner(rows.map(r => r.email));
  if (pick.kind === 'none') {
    console.log(
      'No developer account found to make owner. Sign in once, or set SEED_OWNER_EMAIL in apps/web/.env.local.',
    );

    return null;
  }
  if (pick.kind === 'many') {
    throw new Error(
      `${pick.count} real accounts exist, so the developer cannot be picked. Set SEED_OWNER_EMAIL in apps/web/.env.local.`,
    );
  }
  const found = rows.find(r => r.email === pick.email);

  return found ? { ...found, source: 'the only non-fictional account' } : null;
}

async function campersNamed(pool: pg.Pool, orgId: string, camper: CamperRef): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    'SELECT id FROM people WHERE org_id = $1 AND given_name = $2 AND family_name = $3 AND archived_at IS NULL',
    [orgId, camper.givenName, camper.familyName],
  );
  if (rows.length !== 1) {
    throw new Error(`Expected one camper named ${camper.givenName} ${camper.familyName}, found ${rows.length}.`);
  }

  return rows[0].id;
}

/** A class's fields as the plan gives them, for the service (the teacher and campers are added by their own steps). */
function classInputOf(plan: DatedClass): ClassInput {
  return {
    name: plan.name,
    ageRange: { minAge: plan.minAge, maxAge: plan.maxAge },
    capacity: plan.capacity,
    startsAt: plan.startsAt,
    endsAt: plan.endsAt,
    location: plan.location,
    instructorIds: [],
  };
}

/** Totals for the seeded rows, so the report reads the same whether the run created them or found them. */
async function totalsOf(pool: pg.Pool, orgId: string): Promise<ClassCounts> {
  const sessionNames = SESSION_PLAN.map(s => s.name);
  const classNames = CLASS_PLAN.map(c => c.name);
  const sessions = await pool.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM sessions WHERE org_id = $1 AND name = ANY($2)',
    [orgId, sessionNames],
  );
  const classes = await pool.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM class_days WHERE org_id = $1 AND name = ANY($2)',
    [orgId, classNames],
  );
  const teachers = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM org_members m JOIN users u ON u.id = m.user_id
      WHERE m.org_id = $1 AND m.role = 'viewer' AND u.email = $2`,
    [orgId, TEACHER_PLAN.email],
  );
  // A class's teachers are its instructors whose person is linked to the teacher's login (migration 0051).
  const assignments = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM class_day_instructors si
       JOIN people p ON p.org_id = si.org_id AND p.id = si.person_id AND p.user_id IS NOT NULL
       JOIN class_days d ON d.id = si.class_day_id AND d.org_id = si.org_id
      WHERE si.org_id = $1 AND d.name = ANY($2)`,
    [orgId, classNames],
  );
  const enrolments = await pool.query<{ status: string; n: number }>(
    `SELECT e.status, count(*)::int AS n FROM enrolments e
       JOIN class_days d ON d.id = e.class_day_id AND d.org_id = e.org_id
      WHERE e.org_id = $1 AND d.name = ANY($2) AND e.status IN ('enrolled', 'waitlisted') GROUP BY e.status`,
    [orgId, classNames],
  );
  const count = (status: string) => enrolments.rows.find(r => r.status === status)?.n ?? 0;

  return {
    sessions: sessions.rows[0].n,
    classes: classes.rows[0].n,
    teachers: teachers.rows[0].n,
    teacherAssignments: assignments.rows[0].n,
    enrolled: count('enrolled'),
    waitlisted: count('waitlisted'),
  };
}

/**
 * Adds the sessions, classes, teacher, enrolments and developer owner. Each step looks for its row first, so a second run creates
 * nothing. Writes go through the services where they exist, so the audit rows are written; the owner membership and the
 * teacher's membership are inserted directly, as the camp's other memberships are (there is no invite flow for them here).
 */
export async function seedClasses(
  pool: pg.Pool,
  repos: Repositories,
  services: Services,
  owner: Actor,
  envEmail: string | undefined,
  now: Date,
): Promise<ClassSeedResult> {
  const orgId = owner.orgId;
  let created = 0;

  // The developer account becomes an owner of the camp, so the camp shows in its list.
  const developer = await developerAccount(pool, envEmail);
  if (developer) {
    const { rows } = await pool.query<{ role: string }>(
      'SELECT role FROM org_members WHERE org_id = $1 AND user_id = $2',
      [orgId, developer.id],
    );
    if (rows[0]?.role !== 'owner') {
      await pool.query(
        `INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'owner')
           ON CONFLICT (org_id, user_id) DO UPDATE SET role = 'owner'`,
        [orgId, developer.id],
      );
      created++;
    }
  }

  const sessionIds = new Map<string, string>();
  for (const plan of resolveSessionPlan(now)) {
    const { rows } = await pool.query<{ id: string }>('SELECT id FROM sessions WHERE org_id = $1 AND name = $2', [
      orgId,
      plan.name,
    ]);
    if (rows[0]) {
      sessionIds.set(plan.name, rows[0].id);
      continue;
    }
    const session = unwrap(
      await services.classes.createSession(owner, {
        name: plan.name,
        description: plan.description,
        startsOn: plan.startsOn,
        endsOn: plan.endsOn,
        isPublic: plan.isPublic,
      }),
      `Session ${plan.name}`,
    );
    // A new session is a draft. The seed's enrolments need it live, so it is published as the owner would.
    unwrap(await services.classes.publishSession(owner, session.id), `Publish ${plan.name}`);
    sessionIds.set(plan.name, session.id);
    created++;
  }

  const classIds = new Map<string, string>();
  for (const plan of resolveClassPlan(now)) {
    const sessionId = sessionIds.get(plan.session);
    if (!sessionId) {
      throw new Error(`No session ${plan.session} for class ${plan.name}.`);
    }
    const { rows } = await pool.query<{ id: string }>(
      'SELECT id FROM class_days WHERE org_id = $1 AND session_id = $2 AND name = $3',
      [orgId, sessionId, plan.name],
    );
    if (rows[0]) {
      classIds.set(plan.name, rows[0].id);
      continue;
    }
    const cls = unwrap(await services.classes.addClass(owner, sessionId, classInputOf(plan)), `Class ${plan.name}`);
    classIds.set(plan.name, cls.id);
    created++;
  }

  // The teacher: an account with viewer access and the instructor role, assigned to the class marked hasTeacher.
  const teacher = await repos.users.upsertFromIdentity({
    authId: fictionalAuthId(TEACHER_PLAN.email),
    email: TEACHER_PLAN.email,
    name: `${TEACHER_PLAN.givenName} ${TEACHER_PLAN.familyName}`,
  });
  const membership = await pool.query<{ role: string }>(
    'SELECT role FROM org_members WHERE org_id = $1 AND user_id = $2',
    [orgId, teacher.id],
  );
  if (!membership.rows[0]) {
    await pool.query(`INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'viewer')`, [orgId, teacher.id]);
    created++;
  }
  // The teacher's roster person, linked to its login, is the class's instructor (the one source for a class's teachers).
  let teacherPersonId = (
    await pool.query<{ id: string }>('SELECT id FROM people WHERE org_id = $1 AND user_id = $2', [orgId, teacher.id])
  ).rows[0]?.id;
  if (!teacherPersonId) {
    teacherPersonId = (
      await pool.query<{ id: string }>(
        `INSERT INTO people (org_id, given_name, family_name, email, user_id, date_of_birth, phone) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [
          orgId,
          TEACHER_PLAN.givenName,
          TEACHER_PLAN.familyName,
          TEACHER_PLAN.email,
          teacher.id,
          TEACHER_PLAN.dateOfBirth,
          TEACHER_PLAN.phone,
        ],
      )
    ).rows[0].id;
    created++;
  }
  await pool.query(
    `INSERT INTO person_roles (org_id, person_id, role) VALUES ($1, $2, 'instructor') ON CONFLICT DO NOTHING`,
    [orgId, teacherPersonId],
  );
  for (const plan of CLASS_PLAN.filter(c => c.hasTeacher)) {
    const classId = classIds.get(plan.name);
    if (!classId) {
      throw new Error(`No class ${plan.name} to assign the teacher to.`);
    }
    const linked = await pool.query(
      'INSERT INTO class_day_instructors (org_id, class_day_id, person_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
      [orgId, classId, teacherPersonId],
    );
    created += linked.rowCount ?? 0;
  }

  // Enrolments. A class is filled in order; the camper past its capacity is waitlisted.
  for (const plan of CLASS_PLAN) {
    const classId = classIds.get(plan.name);
    if (!classId) {
      throw new Error(`No class ${plan.name} to enrol into.`);
    }
    for (const camper of plan.campers) {
      const camperId = await campersNamed(pool, orgId, camper);
      // Enrolling needs a pass for the class's session, so the camper is given one first, as a purchase would.
      const session = resolveSessionPlan(now).find(s => s.name === plan.session);
      const sessionId = sessionIds.get(plan.session);
      if (!session || !sessionId) {
        throw new Error(`No session ${plan.session} for class ${plan.name}.`);
      }
      const pass = await pool.query(
        'SELECT 1 FROM memberships WHERE session_id = $1 AND person_id = $2 AND revoked_at IS NULL',
        [sessionId, camperId],
      );
      if (pass.rowCount === 0) {
        await services.memberships.add(owner, {
          personId: camperId,
          sessionId,
          plan: 'Session pass',
          startsOn: session.startsOn,
          endsOn: session.endsOn,
        });
      }
      const active = await pool.query(
        `SELECT 1 FROM enrolments WHERE class_day_id = $1 AND person_id = $2 AND status IN ('enrolled', 'waitlisted')`,
        [classId, camperId],
      );
      if (active.rowCount === 0) {
        unwrap(
          await services.classes.enrol(owner, { classId, camperId, waitlistIfFull: true }),
          `Enrolment for ${camper.givenName} in ${plan.name}`,
        );
        created++;
      }
    }
  }

  return {
    ownerEmail: developer?.email ?? null,
    ownerSource: developer?.source ?? null,
    created,
    totals: await totalsOf(pool, orgId),
  };
}

/** The roster's campers the class plan names, checked against the roster so a rename cannot silently break the seed. */
export function plannedCampersAreInRoster(): boolean {
  const named = new Set(families().flatMap(f => f.campers.map(c => `${c.givenName} ${c.familyName}`)));

  return CLASS_PLAN.every(c => c.campers.every(camper => named.has(`${camper.givenName} ${camper.familyName}`)));
}
