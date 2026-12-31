import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate } from '@buxa/db';
import type { InviteEmailSender } from '../../invites/email/InviteEmailSender';
import { PgReminderRepository } from '../PgReminderRepository';
import { sendDueRemindersEverywhere } from '../sendDueReminders';

/*
 * The reminder job against a real database, as the restricted app role: it finds due camps without a signed-in user, reaches only
 * the guardians of enrolled campers, and a second run sends nothing. Skipped without DATABASE_URL.
 */

const url = process.env.DATABASE_URL;

describe.skipIf(!url)('reminders: the job sends each message once', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = randomBytes(5).toString('hex');
  const sentTo: string[] = [];
  const mailer: InviteEmailSender = {
    send: message => {
      sentTo.push(message.to);

      return Promise.resolve({ providerMessageId: `m-${sentTo.length}` });
    },
  };
  let camp = '';
  let owner = '';
  let session = '';

  const one = async (sql: string, params: unknown[]) => (await pool.query<{ id: string }>(sql, params)).rows[0].id;

  beforeAll(async () => {
    await migrate(pool);
    camp = await one(
      `INSERT INTO orgs (name, slug, timezone) VALUES ('Reminders', $1, 'Australia/Sydney') RETURNING id`,
      [`reminders-${tag}`],
    );
    owner = await one(`INSERT INTO users (email, name) VALUES ($1, 'Owner') RETURNING id`, [`rm-${tag}@example.test`]);
    await pool.query(`INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'owner')`, [camp, owner]);
    session = await one(
      `INSERT INTO sessions (org_id, name, starts_on, ends_on) VALUES ($1, 'Forest week', '2027-03-01', '2027-03-05') RETURNING id`,
      [camp],
    );
    const series = await one(
      `INSERT INTO classes (org_id, session_id, name, capacity, location, weekdays, series_starts_at, series_ends_at)
       VALUES ($1, $2, 'Trail', 10, 'Field', ARRAY[1]::smallint[], '2027-03-01T09:00:00+11', '2027-03-01T10:00:00+11') RETURNING id`,
      [camp, session],
    );
    const meeting = await one(
      `INSERT INTO class_meetings (org_id, session_id, class_id, name, starts_at, ends_at, location, capacity)
       VALUES ($1, $2, $3, 'Trail', '2027-03-01T09:00:00+11', '2027-03-01T10:00:00+11', 'Field', 10) RETURNING id`,
      [camp, session, series],
    );
    const person = (given: string, email: string | null) =>
      one(
        `INSERT INTO people (org_id, given_name, family_name, date_of_birth, phone, email)
         VALUES ($1, $2, 'Stone', '2015-03-04', '+1 555 0100', $3) RETURNING id`,
        [camp, given, email],
      );
    const household = await one(`INSERT INTO households (org_id, name) VALUES ($1, 'Stone') RETURNING id`, [camp]);
    const guardian = await person('Ben', `ben-${tag}@example.test`);
    const child = await person('Ada', null);
    await pool.query(
      `INSERT INTO household_members (org_id, household_id, person_id, relationship, is_guardian, can_pickup)
       VALUES ($1, $2, $3, 'parent', true, true), ($1, $2, $4, 'child', false, false)`,
      [camp, household, guardian, child],
    );
    await pool.query(
      `INSERT INTO enrolments (org_id, class_meeting_id, class_id, person_id, status) VALUES ($1, $2, $3, $4, 'enrolled')`,
      [camp, meeting, series, child],
    );
  });

  afterAll(async () => {
    await pool.end();
  });

  it('sends a due reminder to the guardian once, however often it runs', async () => {
    const repo = new PgReminderRepository(pool, owner, camp);
    const due = await repo.startOfCampDay('2027-02-20');
    expect(due?.toISOString()).toBe('2027-02-19T13:00:00.000Z');
    await repo.createReminder({ sessionId: session, body: 'Bring closed-toe shoes.', sendAt: due! });

    const run = () =>
      sendDueRemindersEverywhere({ pool, mailer, enabled: true, now: new Date('2027-02-20T12:00:00Z') });
    await run();
    await run();

    expect(sentTo.filter(to => to.includes(tag))).toEqual([`ben-${tag}@example.test`]);
    expect((await repo.listForSession(session))[0]).toMatchObject({ status: 'sent', sent: 1, failed: 0 });
  });

  it('does nothing when the feature is off', async () => {
    expect(await sendDueRemindersEverywhere({ pool, mailer, enabled: false, now: new Date() })).toEqual({
      status: 'disabled',
    });
  });
});
