import { randomBytes } from 'node:crypto';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '@buxa/db';

/*
 * Phase 6 exit check: a guardian cannot read another family's child by changing an id in the URL, the API or a server action. The data
 * reads are covered in layers/server/src/guardian/__tests__/parentAccess.pg.test.ts. This file drives the three entry points above
 * them: the child page, the calendar route and the contact action. Everything runs against the real database as the parent's login (only
 * the session and the runtime are replaced), so a check lost in a page, a route or the database fails here. Skipped without DATABASE_URL.
 */

const url = process.env.DATABASE_URL;
const h = vi.hoisted(() => ({ pool: undefined as import('pg').Pool | undefined, userId: '' }));

vi.mock('@buxa/server/shared/runtime', () => ({
  getRuntime: () => ({ pool: h.pool, config: { parentPortal: true } }),
}));
vi.mock('@buxa/server/shared/session/index', () => ({
  requireSession: () => Promise.resolve({ user: { id: h.userId, clockFormat: '24h' } }),
  getOptionalSession: () => Promise.resolve(h.userId ? { user: { id: h.userId } } : null),
}));

const { default: ChildPage } = await import('../../app/parent/children/[personId]/page');
const { GET: calendar } = await import('../../app/parent/schedule/calendar/route');
const { updateContactAction } = await import('../../app/parent/contact/actions');
const { default: ContactPage } = await import('../../app/parent/contact/page');

/** True for the error Next.js throws from notFound(). */
const isNotFound = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  (error as { digest?: string }).digest === 'NEXT_HTTP_ERROR_FALLBACK;404';

describe.skipIf(!url)('parent portal: a guardian changing an id in the page, the route or the action', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = randomBytes(5).toString('hex');
  let camp = '';
  let otherCamp = '';
  let owner = '';
  let loginA = '';
  let loginB = '';
  let guardianA = '';
  let guardianB = '';
  let childA = '';
  let childB = '';

  const page = (personId: string, campId = camp) =>
    ChildPage({ params: Promise.resolve({ personId }), searchParams: Promise.resolve({ camp: campId }) });
  const calendarFor = (query: string) =>
    calendar(new Request(`https://camp.example.test/parent/schedule/calendar?${query}`));
  const form = (fields: Record<string, string>) => {
    const data = new FormData();
    for (const [name, value] of Object.entries(fields)) {
      data.set(name, value);
    }

    return data;
  };
  const phoneOf = (personId: string) =>
    withOrg(
      pool,
      owner,
      camp,
      async db =>
        (await db.query<{ phone: string }>(`SELECT phone FROM people WHERE id = $1`, [personId])).rows[0].phone,
    );

  beforeAll(async () => {
    h.pool = pool;
    await migrate(pool);
    const orgs = await pool.query<{ id: string }>(
      `INSERT INTO orgs (name, slug, timezone) VALUES ('Guardian access', $1, 'Australia/Sydney'), ('Elsewhere', $2, 'Australia/Sydney') RETURNING id`,
      [`guardian-access-${tag}`, `guardian-else-${tag}`],
    );
    [camp, otherCamp] = orgs.rows.map(r => r.id);
    const users = await pool.query<{ id: string }>(
      `INSERT INTO users (email, name) SELECT 'ga-' || $1 || '-' || n || '@example.test', 'u' || n FROM generate_series(1, 3) n RETURNING id`,
      [tag],
    );
    [owner, loginA, loginB] = users.rows.map(r => r.id);
    await pool.query(`INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'owner')`, [camp, owner]);

    await withOrg(pool, owner, camp, async db => {
      const person = async (given: string, family: string, phone: string, dob: string) =>
        (
          await db.query<{ id: string }>(
            `INSERT INTO people (org_id, given_name, family_name, date_of_birth, phone) VALUES (current_org(), $1, $2, $3, $4) RETURNING id`,
            [given, family, dob, phone],
          )
        ).rows[0].id;
      guardianA = await person('Ada', 'Alder', '+1 555 0201', '1984-02-02');
      childA = await person('Ami', 'Alder', '+1 555 0202', '2015-03-04');
      guardianB = await person('Ben', 'Birch', '+1 555 0301', '1983-03-03');
      childB = await person('Bea', 'Birch', '+1 555 0302', '2016-04-05');
      for (const [name, guardian, child] of [
        ['Alder family', guardianA, childA],
        ['Birch family', guardianB, childB],
      ] as const) {
        const household = (
          await db.query<{ id: string }>(
            `INSERT INTO households (org_id, name) VALUES (current_org(), $1) RETURNING id`,
            [name],
          )
        ).rows[0].id;
        await db.query(
          `INSERT INTO household_members (org_id, household_id, person_id, relationship, is_guardian) VALUES
             (current_org(), $1, $2, 'Parent', true), (current_org(), $1, $3, 'Child', false)`,
          [household, guardian, child],
        );
      }

      // Family B's child is enrolled in a class, so the calendar has something to leak.
      const session = (
        await db.query<{ id: string }>(
          `INSERT INTO sessions (org_id, name) VALUES (current_org(), 'Summer 2027') RETURNING id`,
        )
      ).rows[0].id;
      const klass = (
        await db.query<{ id: string }>(
          `INSERT INTO classes (org_id, session_id, name, location, capacity, weekdays, series_starts_at, series_ends_at)
           VALUES (current_org(), $1, 'Birch pottery', 'Studio 4', 10, ARRAY[1]::smallint[], '2027-07-05T00:00:00Z', '2027-07-09T00:00:00Z') RETURNING id`,
          [session],
        )
      ).rows[0].id;
      const meeting = (
        await db.query<{ id: string }>(
          `INSERT INTO class_meetings (org_id, session_id, class_id, starts_at, ends_at, location, capacity)
           VALUES (current_org(), $1, $2, '2027-07-06T09:00:00Z', '2027-07-06T10:00:00Z', 'Studio 4', 10) RETURNING id`,
          [session, klass],
        )
      ).rows[0].id;
      await db.query(
        `INSERT INTO enrolments (org_id, class_meeting_id, class_id, person_id, status) VALUES (current_org(), $1, $2, $3, 'enrolled')`,
        [meeting, klass, childB],
      );
    });

    await pool.query(`INSERT INTO guardian_logins (org_id, user_id, person_id) VALUES ($1, $2, $3), ($1, $4, $5)`, [
      camp,
      loginA,
      guardianA,
      loginB,
      guardianB,
    ]);
  });

  beforeEach(() => {
    h.userId = loginA;
  });

  afterAll(async () => {
    await pool.end();
  });

  describe('the child page, /parent/children/[personId]', () => {
    it('shows the guardian their own child (positive control)', async () => {
      await expect(page(childA)).resolves.toBeTruthy();
    });

    it('is not found for a child of another family, and for the same child as its own guardian it is found', async () => {
      await expect(page(childB)).rejects.toSatisfy(isNotFound);
      h.userId = loginB;
      await expect(page(childB)).resolves.toBeTruthy();
    });

    it('is not found for the other family’s guardian person, who is not a child of this login', async () => {
      await expect(page(guardianB)).rejects.toSatisfy(isNotFound);
    });

    it('is not found for an id that does not exist', async () => {
      await expect(page('6f1c2b8e-9a3d-4c5e-8f70-1a2b3c4d5e6f')).rejects.toSatisfy(isNotFound);
    });

    it('is not found (404) for an id that is not a uuid', async () => {
      await expect(page('not-a-uuid')).rejects.toSatisfy(isNotFound);
      await expect(page(`${childA}' OR '1'='1`)).rejects.toSatisfy(isNotFound);
    });

    it('is not found for a camp the login does not guard, even with the right child', async () => {
      await expect(page(childA, otherCamp)).rejects.toSatisfy(isNotFound);
    });
  });

  describe('the calendar route, /parent/schedule/calendar', () => {
    it('returns the guardian’s own schedule, with no other family’s class (positive control)', async () => {
      const response = await calendarFor(`camp=${camp}&child=all`);

      expect(response.status).toBe(200);
      expect(await response.text()).not.toContain('Birch pottery');
    });

    it('answers 404 for another family’s child, and gives that family’s guardian their class', async () => {
      const refused = await calendarFor(`camp=${camp}&child=${childB}`);

      expect(refused.status).toBe(404);
      expect(await refused.text()).not.toContain('Birch pottery');

      h.userId = loginB;
      const allowed = await calendarFor(`camp=${camp}&child=${childB}`);

      expect(allowed.status).toBe(200);
      expect(await allowed.text()).toContain('Birch pottery');
    });

    it('answers 404 for a child id that is not a uuid, and for a camp the login does not guard', async () => {
      expect((await calendarFor(`camp=${camp}&child=not-a-uuid`)).status).toBe(404);
      expect((await calendarFor(`camp=${otherCamp}&child=${childA}`)).status).toBe(404);
      expect((await calendarFor(`child=${childA}`)).status).toBe(404);
    });

    it('answers 401 without a session', async () => {
      h.userId = '';

      expect((await calendarFor(`camp=${camp}&child=${childB}`)).status).toBe(401);
    });
  });

  describe('the contact page, /parent/contact', () => {
    it('opens with the guardian’s own saved phone, and not another family’s', async () => {
      const html = renderToStaticMarkup(await ContactPage({ searchParams: Promise.resolve({ camp }) }));

      expect(html).toContain(`value="${await phoneOf(guardianA)}"`);
      expect(html).not.toContain(await phoneOf(guardianB));
    });
  });

  describe('the contact action, updateContactAction', () => {
    it('changes only the signed-in guardian’s own phone, whatever person id the form carries', async () => {
      const before = {
        guardianB: await phoneOf(guardianB),
        childA: await phoneOf(childA),
        childB: await phoneOf(childB),
      };

      await expect(
        updateContactAction(
          form({ camp, phone: '+1 555 9999', email: '', person: guardianB, personId: childB, personID: childA }),
        ),
      ).rejects.toMatchObject({ digest: expect.stringContaining('NEXT_REDIRECT') as string });

      expect(await phoneOf(guardianA)).toBe('+1 555 9999');
      expect(await phoneOf(guardianB)).toBe(before.guardianB);
      expect(await phoneOf(childA)).toBe(before.childA);
      expect(await phoneOf(childB)).toBe(before.childB);
    });

    it('is not found for a camp the login does not guard, and writes nothing', async () => {
      await expect(updateContactAction(form({ camp: otherCamp, phone: '+1 555 8888', email: '' }))).rejects.toSatisfy(
        isNotFound,
      );
      await expect(updateContactAction(form({ phone: '+1 555 8888', email: '' }))).rejects.toSatisfy(isNotFound);

      expect(await phoneOf(guardianA)).not.toBe('+1 555 8888');
    });
  });
});
