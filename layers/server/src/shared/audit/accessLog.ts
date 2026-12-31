import type { Pool } from 'pg';
import { withOrg } from '@buxa/db';

/*
 * Who viewed, downloaded or exported children's records. Entries hold ids only: no name, answer or file content. The database
 * sets who and when (buxa_log_access_v1, migration 0014), and only the camp's owner reads them.
 *
 * A download or an export is recorded before anything is sent, and fails when it cannot be. A view uses recordView, which does not
 * hold back the page.
 */
export type AccessAction = 'view' | 'download' | 'export';

export interface AccessEntry {
  action: AccessAction;
  /** What was reached, such as 'person', 'registration' or 'attendance_csv'. */
  subject: string;
  ids: readonly string[];
}

export interface AccessLog {
  record(who: { userId: string; orgId: string }, entry: AccessEntry): Promise<void>;
}

export class PgAccessLog implements AccessLog {
  constructor(private readonly pool: Pool) {}

  async record(who: { userId: string; orgId: string }, entry: AccessEntry): Promise<void> {
    await withOrg(this.pool, who.userId, who.orgId, db =>
      db.query('SELECT buxa_log_access_v1($1, $2, $3, $4::uuid[])', [
        who.orgId,
        entry.action,
        entry.subject,
        entry.ids,
      ]),
    );
  }
}

export class InMemoryAccessLog implements AccessLog {
  readonly entries: (AccessEntry & { userId: string; orgId: string })[] = [];

  record(who: { userId: string; orgId: string }, entry: AccessEntry): Promise<void> {
    this.entries.push({ ...entry, userId: who.userId, orgId: who.orgId });

    return Promise.resolve();
  }
}

export async function recordView(
  log: AccessLog,
  who: { userId: string; orgId: string },
  subject: string,
  ids: readonly string[],
): Promise<void> {
  try {
    await log.record(who, { action: 'view', subject, ids });
  } catch (error) {
    console.error('access log failed', error instanceof Error ? error.name : 'unknown');
  }
}
