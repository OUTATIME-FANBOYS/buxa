import type { Pool } from 'pg';
import type { InviteEmailSender } from '../invites/email/InviteEmailSender';
import { PgReminderRepository } from './PgReminderRepository';
import { runDueReminders } from './reminderService';

/** The scheduled job: sends every due reminder of every camp, one camp at a time under its own row-level security. */
export async function sendDueRemindersEverywhere(deps: {
  pool: Pool;
  mailer: InviteEmailSender;
  enabled: boolean;
  now: Date;
}): Promise<{ status: 'disabled' } | { status: 'ran'; camps: number; sent: number; failed: number }> {
  if (!deps.enabled) {
    return { status: 'disabled' };
  }
  const { rows } = await deps.pool.query<{ org_id: string; user_id: string | null }>(
    'SELECT org_id, user_id FROM buxa_orgs_with_due_reminders($1)',
    [deps.now],
  );
  let sent = 0;
  let failed = 0;
  for (const camp of rows) {
    // A camp with no owner cannot be read under row-level security, so it waits.
    if (camp.user_id === null) {
      continue;
    }
    const result = await runDueReminders(
      { repo: new PgReminderRepository(deps.pool, camp.user_id, camp.org_id), mailer: deps.mailer, enabled: true },
      deps.now,
    );
    if (result.status === 'ran') {
      sent += result.sent;
      failed += result.failed;
    }
  }

  return { status: 'ran', camps: rows.length, sent, failed };
}
