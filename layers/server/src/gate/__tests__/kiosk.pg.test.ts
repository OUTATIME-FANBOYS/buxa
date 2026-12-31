import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '@buxa/db';
import type { Actor } from '@buxa/domain';
import { KIOSK_CODE_REFUSED, KIOSK_LOCKED } from '@buxa/contracts';
import { createBadgeCipher } from '../../credentials/badgeCipher';
import { createPgRateLimiter } from '../../shared/rateLimit/limiter';
import { createKioskService } from '../createKioskService';
import { PgKioskRepository } from '../PgKioskRepository';
import { gateToken, hashGateSecret } from '../gateSecrets';

// The tablet kiosk (migration 0012) through the real service and database. Needs DATABASE_URL; skipped without it.

const url = process.env.DATABASE_URL;
const PEPPER = 'k'.repeat(40);

describe.skipIf(!url)('tablet check-in kiosk', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = randomBytes(4).toString('hex');
  const service = createKioskService({
    kiosk: new PgKioskRepository(pool),
    pepper: PEPPER,
    cipher: createBadgeCipher(() => Buffer.alloc(32, 7)),
    limiter: createPgRateLimiter(pool),
    clock: () => new Date(),
  });
  let org = '';
  let staff: Actor;
  const address = () => `addr-${randomUUID()}`;

  const one = async (sql: string, values: unknown[] = []) => (await pool.query<{ id: string }>(sql, values)).rows[0].id;

  async function member(role: 'staff' | 'viewer'): Promise<Actor> {
    const userId = await one(`INSERT INTO users (email, name) VALUES ($1, 'Test') RETURNING id`, [
      `${randomUUID()}@example.test`,
    ]);
    await pool.query('INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, $3)', [org, userId, role]);

    return { userId, orgId: org, role };
  }

  async function makeSession(name: string): Promise<{ session: string; meeting: string }> {
    const session = await one('INSERT INTO sessions (org_id, name) VALUES ($1, $2) RETURNING id', [org, name]);
    const meeting = await one(
      `INSERT INTO class_days (org_id, session_id, name, capacity, location, starts_at, ends_at)
       VALUES ($1, $2, $3, 20, $3, now(), now() + interval '2 hours') RETURNING id`,
      [org, session, name],
    );

    return { session, meeting };
  }

  /** A household with one child enrolled in the meeting, and a confirmed phone for it. */
  async function family(meeting: string, given: string) {
    const household = await one('INSERT INTO households (org_id, name) VALUES ($1, $2) RETURNING id', [org, given]);
    const child = await one(
      `INSERT INTO people (org_id, given_name, family_name, date_of_birth, phone)
       VALUES ($1, $2, 'Stone', '2014-02-01', '+1 555 0100') RETURNING id`,
      [org, given],
    );
    const guardian = await one(
      `INSERT INTO people (org_id, given_name, family_name, date_of_birth, phone)
       VALUES ($1, 'Parent', 'Stone', '1985-02-01', '+1 555 0100') RETURNING id`,
      [org],
    );
    await pool.query(
      `INSERT INTO household_members (org_id, household_id, person_id, relationship, is_guardian)
       VALUES ($1, $2, $3, 'child', false), ($1, $2, $4, 'parent', true)`,
      [org, household, child, guardian],
    );
    await pool.query(
      `INSERT INTO enrolments (org_id, class_day_id, person_id, status) VALUES ($1, $2, $3, 'enrolled')`,
      [org, meeting, child],
    );
    const deviceToken = gateToken();
    const device = await one(
      `INSERT INTO device_tokens (org_id, household_id, guardian_person_id, token_hash, expires_at)
       VALUES ($1, $2, $3, $4, now() + interval '1 day') RETURNING id`,
      [org, household, guardian, hashGateSecret(PEPPER, 'device', deviceToken)],
    );

    return { household, child, device, deviceToken };
  }

  async function kioskFor(session: string) {
    await service.createLink(staff, session);
    const link = (await service.admin(staff)).links.find(l => l.sessionId === session)!;
    const status = await service.status(link.token);
    if (status.kind !== 'open') {
      throw new Error('the kiosk link does not open');
    }

    return { ...link, phoneToken: status.phoneToken };
  }

  async function codeFor(phoneToken: string, deviceToken: string): Promise<string> {
    const result = await service.issueCode({ phoneToken, deviceToken });
    if (result.kind !== 'ok') {
      throw new Error(result.message);
    }

    return result.code;
  }

  const wrongFor = (code: string) => String((Number(code) + 1) % 10_000).padStart(4, '0');

  beforeAll(async () => {
    await migrate(pool);
    org = await one(`INSERT INTO orgs (name, slug) VALUES ('Kiosk Camp', $1) RETURNING id`, [`kiosk-${tag}`]);
    staff = await member('staff');
  });

  afterAll(async () => {
    await pool.end();
  });

  it('a code from a confirmed phone checks that family in, once, with first name and initial only', async () => {
    const { session, meeting } = await makeSession('Art');
    const mia = await family(meeting, 'Mia');
    await family(meeting, 'Zoe');
    const kiosk = await kioskFor(session);
    const code = await codeFor(kiosk.phoneToken, mia.deviceToken);
    expect(code).toMatch(/^\d{4}$/);

    const reply = await service.redeem({ token: kiosk.token, code }, address());
    if (reply.kind !== 'ok') {
      throw new Error(reply.message);
    }
    expect(reply.children).toEqual([{ personId: mia.child, givenName: 'Mia', familyInitial: 'S', onSite: false }]);
    expect(await service.redeem({ token: kiosk.token, code }, address())).toEqual({
      kind: 'refused',
      message: KIOSK_CODE_REFUSED,
    });

    const call = { token: kiosk.token, grant: reply.grant, personId: mia.child };
    expect(await service.checkIn(call)).toBe('ok');
    expect(await service.checkIn(call)).toBe('already_on_site');
    await service.close({ token: kiosk.token, grant: reply.grant });
    expect(await service.checkIn(call)).toBe('refused');

    const { rows } = await pool.query<{ action: string; data: { via?: string } }>(
      `SELECT action, data FROM audit_log WHERE org_id = $1 ORDER BY at, id`,
      [org],
    );
    const actions = rows.map(r => r.action);
    for (const action of ['kiosk.link_create', 'kiosk.code_issue', 'kiosk.code_redeem', 'attendance.check_in']) {
      expect(actions).toContain(action);
    }
    expect(rows.find(r => r.action === 'attendance.check_in')?.data.via).toBe('kiosk');
    const stored = await pool.query('SELECT 1 FROM kiosk_codes WHERE org_id = $1 AND code_hash = $2', [
      org,
      Buffer.from(code),
    ]);
    expect(stored.rowCount).toBe(0);
  });

  it('the grant only reaches its own household’s children', async () => {
    const { session, meeting } = await makeSession('Clay');
    const ann = await family(meeting, 'Ann');
    const bo = await family(meeting, 'Bo');
    const kiosk = await kioskFor(session);
    const reply = await service.redeem(
      { token: kiosk.token, code: await codeFor(kiosk.phoneToken, ann.deviceToken) },
      address(),
    );
    if (reply.kind !== 'ok') {
      throw new Error(reply.message);
    }
    expect(await service.checkIn({ token: kiosk.token, grant: reply.grant, personId: bo.child })).toBe('not_booked');
  });

  it('a code expires, a newer one replaces it, and it works only on its own link', async () => {
    const first = await makeSession('Drums');
    const second = await makeSession('Flute');
    const kid = await family(first.meeting, 'Kit');
    const a = await kioskFor(first.session);
    const b = await kioskFor(second.session);

    const old = await codeFor(a.phoneToken, kid.deviceToken);
    const next = await codeFor(a.phoneToken, kid.deviceToken);
    if (old !== next) {
      expect((await service.redeem({ token: a.token, code: old }, address())).kind).toBe('refused');
    }
    expect((await service.redeem({ token: b.token, code: next }, address())).kind).toBe('refused');
    await pool.query(`UPDATE kiosk_codes SET expires_at = now() - interval '1 second' WHERE device_id = $1`, [
      kid.device,
    ]);
    expect((await service.redeem({ token: a.token, code: next }, address())).kind).toBe('refused');
    // No child of this household is booked in the second session.
    expect((await service.issueCode({ phoneToken: b.phoneToken, deviceToken: kid.deviceToken })).kind).toBe('refused');
  });

  it('a revoked phone cannot get a code, nor use one it already has', async () => {
    const { session, meeting } = await makeSession('Chess');
    const kid = await family(meeting, 'Rae');
    const kiosk = await kioskFor(session);
    const code = await codeFor(kiosk.phoneToken, kid.deviceToken);
    await pool.query('UPDATE device_tokens SET revoked_at = now() WHERE id = $1', [kid.device]);
    expect((await service.redeem({ token: kiosk.token, code }, address())).kind).toBe('refused');
    expect((await service.issueCode({ phoneToken: kiosk.phoneToken, deviceToken: kid.deviceToken })).kind).toBe(
      'refused',
    );
  });

  it('locks a link after ten wrong codes, even for the right one, and even across addresses', async () => {
    const { session, meeting } = await makeSession('Robots');
    const kid = await family(meeting, 'Ivy');
    const kiosk = await kioskFor(session);
    const code = await codeFor(kiosk.phoneToken, kid.deviceToken);
    for (let i = 0; i < 10; i += 1) {
      expect(await service.redeem({ token: kiosk.token, code: wrongFor(code) }, address())).toEqual({
        kind: 'refused',
        message: KIOSK_CODE_REFUSED,
      });
    }
    expect(await service.redeem({ token: kiosk.token, code }, address())).toEqual({
      kind: 'refused',
      message: KIOSK_LOCKED,
    });
    // The daily limit holds after the short window has passed.
    await pool.query(
      `UPDATE kiosk_links SET wrong_window_start = now() - interval '11 minutes', wrong_day_count = 30 WHERE id = $1`,
      [kiosk.linkId],
    );
    expect(await service.redeem({ token: kiosk.token, code }, address())).toEqual({
      kind: 'refused',
      message: KIOSK_LOCKED,
    });
  });

  it('locks an address that enters wrong codes on more than one link', async () => {
    const kites = await makeSession('Kites');
    const two = await makeSession('Boats');
    const kid = await family(two.meeting, 'Uma');
    const a = await kioskFor(kites.session);
    const b = await kioskFor(two.session);
    const from = address();
    for (let i = 0; i < 10; i += 1) {
      await service.redeem({ token: a.token, code: '0000' }, from);
    }
    const code = await codeFor(b.phoneToken, kid.deviceToken);
    expect(await service.redeem({ token: b.token, code }, from)).toEqual({ kind: 'refused', message: KIOSK_LOCKED });
    expect((await service.redeem({ token: b.token, code }, address())).kind).toBe('ok');
  });

  it('a link stops when replaced, revoked or its session ends; the QR token opens no keypad', async () => {
    const { session } = await makeSession('Film');
    const first = await kioskFor(session);
    expect((await service.status(first.phoneToken)).kind).toBe('invalid');
    const second = await kioskFor(session);
    expect((await service.status(first.token)).kind).toBe('invalid');
    await service.revokeLink(staff, second.linkId);
    expect((await service.status(second.token)).kind).toBe('invalid');

    const third = await kioskFor(session);
    await pool.query(`UPDATE sessions SET starts_on = current_date - 9, ends_on = current_date - 2 WHERE id = $1`, [
      session,
    ]);
    expect((await service.status(third.token)).kind).toBe('invalid');
    await expect(service.createLink(staff, session)).rejects.toThrow(/ended/);
  });

  it('only staff manage links, and the request role cannot read codes', async () => {
    const viewer = await member('viewer');
    await expect(service.admin(viewer)).rejects.toThrow();
    const seen = await withOrg(pool, viewer.userId, org, db => db.query('SELECT id FROM kiosk_links'));
    expect(seen.rowCount).toBe(0);
    await expect(withOrg(pool, staff.userId, org, db => db.query('SELECT id FROM kiosk_codes'))).rejects.toThrow();
  });
});
