import type { Pool, PoolClient, QueryResultRow } from 'pg';
import { withOrg } from '@buxa/db';
import type { ReminderRepository, ReminderRecord, SendKey, SendOutcome, SessionRecipient } from './ReminderRepository';
import type { ReminderStatus } from './reminderRules';

/* Reminders in Postgres, for one camp, acting as one of its staff. Row-level security limits every statement to that camp. */

interface ReminderRow {
  id: string;
  session_id: string;
  body: string;
  send_at: Date;
  status: ReminderStatus;
  session_name: string;
  starts_on: string;
}

const SELECT = `SELECT r.id, r.session_id, r.body, r.send_at, r.status, s.name AS session_name,
       to_char(s.starts_on, 'YYYY-MM-DD') AS starts_on
  FROM public.session_reminders r
  JOIN public.sessions s ON s.org_id = r.org_id AND s.id = r.session_id
 WHERE r.org_id = $1`;

/** The session's first day is a calendar date, so it is held as that date at midnight UTC and shown in UTC. */
const toRecord = (row: ReminderRow): ReminderRecord => ({
  id: row.id,
  sessionId: row.session_id,
  body: row.body,
  sendAt: row.send_at,
  status: row.status,
  sessionName: row.session_name,
  sessionStartsAt: new Date(`${row.starts_on}T00:00:00Z`),
});

/** The campers enrolled in a class of the session. */
const ENROLLED = `SELECT e.person_id FROM public.enrolments e
  JOIN public.class_meetings m ON m.org_id = e.org_id AND m.id = e.class_meeting_id
 WHERE e.org_id = $1 AND m.session_id = $2 AND e.status = 'enrolled'`;

export class PgReminderRepository implements ReminderRepository {
  constructor(
    private readonly pool: Pool,
    private readonly userId: string,
    private readonly orgId: string,
  ) {}

  async listScheduled(): Promise<ReminderRecord[]> {
    const rows = await this.rows<ReminderRow>(`${SELECT} AND r.status = 'scheduled'`, [this.orgId]);

    return rows.map(toRecord);
  }

  /** Every reminder of one session, soonest first, with how many sends failed. For the staff page. */
  async listForSession(sessionId: string): Promise<(ReminderRecord & { sent: number; failed: number })[]> {
    const rows = await this.rows<ReminderRow & { sent: string; failed: string }>(
      `SELECT x.*,
              (SELECT count(*) FROM public.reminder_sends d WHERE d.reminder_id = x.id AND d.status = 'sent') AS sent,
              (SELECT count(*) FROM public.reminder_sends d WHERE d.reminder_id = x.id AND d.status = 'failed') AS failed
         FROM (${SELECT} AND r.session_id = $2) x
        ORDER BY x.send_at`,
      [this.orgId, sessionId],
    );

    return rows.map(row => ({ ...toRecord(row), sent: Number(row.sent), failed: Number(row.failed) }));
  }

  async createReminder(input: { sessionId: string; body: string; sendAt: Date }): Promise<ReminderRecord> {
    const [{ id }] = await this.rows<{ id: string }>(
      `INSERT INTO public.session_reminders (org_id, session_id, body, send_at, created_by)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [this.orgId, input.sessionId, input.body, input.sendAt, this.userId],
    );
    const record = await this.findReminder(id);
    if (!record) {
      throw new Error('The reminder was not saved.');
    }

    return record;
  }

  async findReminder(reminderId: string): Promise<ReminderRecord | null> {
    const [row] = await this.rows<ReminderRow>(`${SELECT} AND r.id = $2`, [this.orgId, reminderId]);

    return row ? toRecord(row) : null;
  }

  /** What the email says about a session, for a preview before anything is saved. */
  async sessionStart(sessionId: string): Promise<{ sessionName: string; sessionStartsAt: Date } | null> {
    const [row] = await this.rows<{ name: string; starts_on: string }>(
      `SELECT name, to_char(starts_on, 'YYYY-MM-DD') AS starts_on FROM public.sessions WHERE org_id = $1 AND id = $2`,
      [this.orgId, sessionId],
    );

    return row ? { sessionName: row.name, sessionStartsAt: new Date(`${row.starts_on}T00:00:00Z`) } : null;
  }

  /** Midnight on a date in the camp's own time zone. */
  async startOfCampDay(day: string): Promise<Date | null> {
    const [row] = await this.rows<{ at: Date }>(
      `SELECT ($2::date)::timestamp AT TIME ZONE timezone AS at FROM public.orgs WHERE id = $1`,
      [this.orgId, day],
    );

    return row?.at ?? null;
  }

  async cancel(reminderId: string): Promise<void> {
    await this.rows(
      `UPDATE public.session_reminders SET status = 'cancelled' WHERE org_id = $1 AND id = $2 AND status = 'scheduled'`,
      [this.orgId, reminderId],
    );
  }

  async sessionCamperNames(sessionId: string): Promise<string[]> {
    const rows = await this.rows<{ given_name: string; family_name: string }>(
      `SELECT given_name, family_name FROM public.people WHERE org_id = $1 AND id IN (${ENROLLED})`,
      [this.orgId, sessionId],
    );

    return rows.flatMap(row => [row.given_name, row.family_name]);
  }

  async sessionRecipients(sessionId: string): Promise<SessionRecipient[]> {
    const rows = await this.rows<{ person_id: string; email: string }>(
      `SELECT DISTINCT g.id AS person_id, g.email
         FROM public.household_members child
         JOIN public.household_members guardian
           ON guardian.org_id = child.org_id AND guardian.household_id = child.household_id AND guardian.is_guardian
         JOIN public.people g ON g.org_id = guardian.org_id AND g.id = guardian.person_id
        WHERE child.org_id = $1 AND child.person_id IN (${ENROLLED}) AND guardian.person_id <> child.person_id
          AND g.archived_at IS NULL AND g.email IS NOT NULL AND btrim(g.email) <> ''`,
      [this.orgId, sessionId],
    );

    return rows.map(row => ({ personId: row.person_id, email: row.email }));
  }

  async claimSend(key: SendKey): Promise<boolean> {
    const rows = await this.rows(
      `INSERT INTO public.reminder_sends (org_id, reminder_id, session_id, recipient_person_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (reminder_id, recipient_person_id, session_id) DO NOTHING
       RETURNING id`,
      [this.orgId, key.reminderId, key.sessionId, key.personId],
    );

    return rows.length === 1;
  }

  async finishSend(key: SendKey, outcome: SendOutcome): Promise<void> {
    await this.rows(
      `UPDATE public.reminder_sends SET status = $5, provider_message_id = $6, finished_at = now()
        WHERE org_id = $1 AND reminder_id = $2 AND session_id = $3 AND recipient_person_id = $4`,
      [this.orgId, key.reminderId, key.sessionId, key.personId, outcome.status, outcome.providerMessageId],
    );
  }

  async markSent(reminderId: string, at: Date): Promise<void> {
    await this.rows(
      `UPDATE public.session_reminders SET status = 'sent', sent_at = $3
        WHERE org_id = $1 AND id = $2 AND status = 'scheduled'`,
      [this.orgId, reminderId, at],
    );
  }

  private rows<T extends QueryResultRow>(sql: string, params: unknown[]): Promise<T[]> {
    return withOrg(this.pool, this.userId, this.orgId, async (db: PoolClient) => (await db.query<T>(sql, params)).rows);
  }
}
