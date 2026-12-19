import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor } from '@buxa/domain';
import { createClassService } from '../../../classes/ClassService';
import type { InMemoryClassRepository } from '../../../classes/InMemoryClassRepository';
import { JULY_SESSION, enrolAsMember, painting, robotics } from '../../../classes/__tests__/fixtures';
import { createCamp, linkTeacher, type Camp } from '../../../shared/__tests__/support';

/*
 * Phase 6 exit test, instructor data: the portal loader returns the allowlisted roster fields and nothing else. The real class
 * service and in-memory store are wired in, and each camper is created with contact and emergency-contact values (made-up) that
 * must never appear in anything the loader returns. Camp day is 10 July 2027 (UTC).
 */

const h = vi.hoisted(() => ({ classes: undefined as unknown as object, portalOn: true }));
vi.mock('../../../shared/runtime', () => ({ getRuntime: () => ({ services: { classes: h.classes } }) }));
vi.mock('../../../shared/session/index', () => ({
  requireSession: vi.fn(),
  getCurrentCamp: vi.fn(),
  toActor: vi.fn(),
}));
vi.mock('@buxa/shared/config/features', () => ({ instructorPortalOn: () => h.portalOn }));

const { loadPortalRoster } = await import('../loadPortal');

const ROBOTICS_TIMES = { startsAt: '2027-07-10T09:00:00Z', endsAt: '2027-07-10T12:00:00Z' };
const PAINTING_TIMES = { startsAt: '2027-07-10T13:00:00Z', endsAt: '2027-07-10T15:00:00Z' };
const ALLOWED_ROW_KEYS = ['age', 'camperId', 'name'];
// Made-up values stored on each camper. None may appear anywhere in a loaded roster.
const SENSITIVE = ['kim.camp@example.test', '+1 555 0142', '12 Lakeside Road', 'Gus Guardian', '+1 555 0177', 'peanut'];
const FORBIDDEN_KEY = /email|phone|address|guardian|medical|allerg|emergency|household|dateOfBirth|dob|note|contact/i;

async function build() {
  const camp: Camp = await createCamp('UTC', '2027-07-10T09:00:00Z');
  const admin = camp.actor('admin');
  const teacher: Actor = camp.actor('teacher');
  const classes = createClassService({
    repo: camp.repos.classes,
    timezoneOf: () => Promise.resolve('UTC'),
    clock: () => new Date('2027-07-10T09:00:00Z'),
  });
  h.classes = classes;
  const store = camp.repos.classes as InMemoryClassRepository;

  const session = await classes.createSession(admin, JULY_SESSION);
  if (!session.ok) {
    throw new Error('session');
  }
  await classes.publishSession(admin, session.value.id);
  const teacherPersonId = await linkTeacher(camp, teacher.userId);
  const mine = await classes.addClass(admin, session.value.id, {
    ...robotics,
    capacity: 10,
    ...ROBOTICS_TIMES,
    instructorIds: [teacherPersonId],
  });
  const theirs = await classes.addClass(admin, session.value.id, { ...painting, ...PAINTING_TIMES, instructorIds: [] });
  if (!mine.ok || !theirs.ok) {
    throw new Error('class');
  }
  const family = await camp.people.create(admin, {
    givenName: 'Gus',
    familyName: 'Guardian',
    dateOfBirth: '1980-01-01',
    phone: '+1 555 0177',
    roles: ['guardian'],
    newHouseholdName: 'Camp family',
    relationship: 'Parent',
  });
  const household = family.households[0].id;
  for (const [givenName, dob, classId] of [
    ['Kim', '2017-03-01', mine.value.id],
    ['Lia', '2018-05-05', mine.value.id],
    ['Mo', '2016-02-02', theirs.value.id],
  ] as const) {
    const kid = await camp.people.create(admin, {
      givenName,
      familyName: 'Camp',
      dateOfBirth: dob,
      email: `${givenName.toLowerCase()}.camp@example.test`,
      phone: '+1 555 0142',
      roles: ['participant'],
      householdId: household,
      relationship: 'Child',
      emergencyContact: { name: 'Gus Guardian', phone: '+1 555 0177', relationship: 'peanut allergy 12 Lakeside Road' },
    });
    store.seedCamper(camp.orgId, kid.id, `${givenName} Camp`, dob);
    const enrolled = await enrolAsMember(store, classes, admin, { classId, camperId: kid.id, waitlistIfFull: false });
    if (!enrolled.ok) {
      throw new Error(`enrol ${givenName}`);
    }
  }

  return {
    teacher,
    mineId: mine.value.id,
    theirsId: theirs.value.id,
    staff: camp.actor('staff'),
    viewer: camp.actor('viewer'),
  };
}

function keysDeep(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap(keysDeep);
  }
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, inner]) => [key, ...keysDeep(inner)]);
  }

  return [];
}

beforeEach(() => {
  h.portalOn = true;
});

describe('loadPortalRoster data', () => {
  it('returns every roster row with exactly camperId, name and age', async () => {
    const { teacher, mineId } = await build();
    const loaded = await loadPortalRoster(teacher, mineId);

    expect(loaded.ok).toBe(true);
    if (!loaded.ok) {
      return;
    }
    expect(loaded.value.rows.map(r => r.name)).toEqual(['Kim Camp', 'Lia Camp']);
    expect(loaded.value.rows.map(r => r.age)).toEqual([10, 9]);
    for (const row of loaded.value.rows) {
      expect(Object.keys(row).sort()).toEqual(ALLOWED_ROW_KEYS);
    }
  });

  it('returns only className and rows at the top, and the class name is the only other text', async () => {
    const { teacher, mineId } = await build();
    const loaded = await loadPortalRoster(teacher, mineId);

    expect(loaded.ok && Object.keys(loaded.value).sort()).toEqual(['className', 'rows']);
    expect(loaded.ok && loaded.value.className).toBe('Robotics');
  });

  it('carries no contact, guardian, medical or emergency key at any depth, and none of the stored values', async () => {
    const { teacher, mineId } = await build();
    const loaded = await loadPortalRoster(teacher, mineId);

    expect(loaded.ok).toBe(true);
    if (!loaded.ok) {
      return;
    }
    expect(keysDeep(loaded.value).filter(key => FORBIDDEN_KEY.test(key))).toEqual([]);
    const text = JSON.stringify(loaded);
    for (const value of SENSITIVE) {
      expect(text).not.toContain(value);
    }
  });

  it("is not found for another teacher's class, with no roster data in the result", async () => {
    const { teacher, theirsId } = await build();
    const loaded = await loadPortalRoster(teacher, theirsId);

    expect(loaded).toMatchObject({ ok: false });
    expect(JSON.stringify(loaded)).not.toContain('Mo Camp');
  });

  it('is not found for staff and viewers outside the instructor view, and when the portal is off', async () => {
    const { teacher, staff, viewer, mineId } = await build();

    expect(await loadPortalRoster(staff, mineId)).toEqual({ ok: false, reason: 'not-found' });
    expect(await loadPortalRoster(viewer, mineId)).toEqual({ ok: false, reason: 'not-found' });
    h.portalOn = false;
    expect(await loadPortalRoster(teacher, mineId)).toEqual({ ok: false, reason: 'not-found' });
  });
});
