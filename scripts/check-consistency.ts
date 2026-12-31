/**
 * Read-only consistency check: `npm run db:check`. It looks for states the app should never leave behind and prints counts and
 * ids only, never a name or another personal detail. It runs in a read-only transaction. It exits 1 when it finds a problem.
 *
 * It needs a login that sees every camp (MIGRATION_DATABASE_URL). A login under row-level security would see nothing and
 * report a clean database, so it is refused.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { errorMessage, migrationDatabaseUrl, poolConfigFor, readLoginPrivileges, transaction } from '@buxa/db';

interface Check {
  name: string;
  /** A problem fails the run. A note is worth a look but can happen in normal use. */
  level: 'problem' | 'note';
  /** What the ids are. */
  of: string;
  meaning: string;
  /** Returns one column, `id`. */
  sql: string;
}

/** An open visit that started before today in the camp's time zone, split by whether the person is a camper. */
const openVisits = (camper: boolean) => `
  SELECT v.id FROM check_ins v JOIN orgs o ON o.id = v.org_id
   WHERE v.checked_out_at IS NULL
     AND (v.checked_in_at AT TIME ZONE o.timezone)::date < (now() AT TIME ZONE o.timezone)::date
     AND ${camper ? '' : 'NOT '}EXISTS (SELECT 1 FROM person_roles r
                  WHERE r.org_id = v.org_id AND r.person_id = v.person_id AND r.role = 'camper')`;

export const CHECKS: readonly Check[] = [
  {
    name: 'class_over_capacity',
    level: 'problem',
    of: 'classes',
    meaning: 'more enrolled places and live holds than the class holds',
    sql: 'SELECT c.id FROM classes c WHERE series_seats_taken(c.id) > c.capacity',
  },
  {
    name: 'group_over_capacity',
    level: 'problem',
    of: 'groups',
    meaning: 'more active campers than the group holds',
    sql: `SELECT g.id FROM groups g JOIN assignments a ON a.org_id = g.org_id AND a.group_id = g.id
           WHERE a.active AND a.role = 'camper' GROUP BY g.id, g.capacity HAVING count(*) > g.capacity`,
  },
  {
    name: 'room_over_capacity',
    level: 'problem',
    of: 'rooms',
    meaning: 'more active campers than the room holds',
    sql: `SELECT m.id FROM rooms m JOIN assignments a ON a.org_id = m.org_id AND a.room_id = m.id
           WHERE a.active AND a.role = 'camper' GROUP BY m.id, m.capacity HAVING count(*) > m.capacity`,
  },
  {
    name: 'camper_not_checked_out',
    level: 'problem',
    of: 'check_ins',
    meaning: 'a camper visit from a past day is still open (the 23:00 check-out job closes these)',
    sql: openVisits(true),
  },
  {
    name: 'other_visit_open',
    level: 'note',
    of: 'check_ins',
    meaning: 'a staff or other visit from a past day is still open (the job leaves these)',
    sql: openVisits(false),
  },
  {
    name: 'hold_for_enrolled_child',
    level: 'problem',
    of: 'seat_holds',
    meaning: 'a live hold for a child already enrolled in the class, so two places are counted',
    sql: `SELECT h.id FROM seat_holds h
           WHERE h.released_at IS NULL AND h.expires_at > now()
             AND EXISTS (SELECT 1 FROM enrolments e WHERE e.org_id = h.org_id AND e.class_id = h.class_id
                            AND e.person_id = h.person_id AND e.status = 'enrolled')`,
  },
  {
    name: 'live_hold_without_child',
    level: 'problem',
    of: 'seat_holds',
    meaning: 'an unreleased hold that names no child (only rows from before the rule can)',
    sql: 'SELECT id FROM seat_holds WHERE released_at IS NULL AND person_id IS NULL',
  },
  {
    name: 'camp_without_owner',
    level: 'problem',
    of: 'orgs',
    meaning: 'an open camp with no active owner',
    sql: `SELECT o.id FROM orgs o
           WHERE o.archived_at IS NULL
             AND NOT EXISTS (SELECT 1 FROM org_members m WHERE m.org_id = o.id AND m.role = 'owner'
                                AND m.removed_at IS NULL AND (m.expires_at IS NULL OR m.expires_at > now()))`,
  },
  {
    name: 'cleanup_overdue',
    level: 'note',
    of: 'codes and seat_holds',
    meaning: 'rows the daily cleanup should have removed: check that the pg_cron job runs (docs/deploy.md)',
    sql: `SELECT id FROM gate_verification_codes WHERE expires_at < now() - interval '32 days'
          UNION ALL SELECT id FROM kiosk_codes WHERE expires_at < now() - interval '32 days'
          UNION ALL SELECT h.id FROM seat_holds h
           WHERE coalesce(h.released_at, h.expires_at) < now() - interval '32 days'
             AND NOT EXISTS (SELECT 1 FROM registration_classes rc WHERE rc.org_id = h.org_id AND rc.hold_id = h.id)`,
  },
];

/** The daily pg_cron jobs that delete expired data (libs/db/migrations). */
const RETENTION_JOBS = ['buxa-assistant-retention', 'buxa-expired-cleanup'];

/**
 * The retention jobs that will not run. Without pg_cron, migrations only warn, so a hosted database can have none. A local one
 * is expected to have no pg_cron, and is reported only when `required`.
 */
async function missingRetentionJobs(db: pg.PoolClient, required: boolean): Promise<string[]> {
  const installed = await db.query<{ ok: boolean }>("SELECT to_regclass('cron.job') IS NOT NULL AS ok");
  if (!installed.rows[0]?.ok) {
    return required ? RETENTION_JOBS : [];
  }
  const { rows } = await db.query<{ jobname: string }>('SELECT jobname FROM cron.job WHERE active');

  return RETENTION_JOBS.filter(job => !rows.some(r => r.jobname === job));
}

/** At most this many ids are listed per check. The count is always complete. */
const IDS_SHOWN = 20;

export interface Finding {
  name: string;
  level: Check['level'];
  of: string;
  meaning: string;
  count: number;
  ids: string[];
}

/** Runs every check in one read-only transaction and returns those that found something. */
export async function checkConsistency(pool: pg.Pool, { requireJobs = false } = {}): Promise<Finding[]> {
  const privileges = await readLoginPrivileges(pool);
  if (!privileges.superuser && !privileges.bypassRls) {
    throw new Error('This login is under row-level security, so it cannot see every camp. Use the migration login.');
  }

  return transaction(pool, async db => {
    // Repeatable read gives every check the same snapshot. Read only makes a write an error.
    await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const findings: Finding[] = [];
    for (const { name, level, of, meaning, sql } of CHECKS) {
      const { rows } = await db.query<{ id: string }>(`SELECT id FROM (${sql}) found ORDER BY id`);
      if (rows.length > 0) {
        findings.push({
          name,
          level,
          of,
          meaning,
          count: rows.length,
          ids: rows.slice(0, IDS_SHOWN).map(r => r.id),
        });
      }
    }
    const missing = await missingRetentionJobs(db, requireJobs);
    if (missing.length > 0) {
      findings.push({
        name: 'retention_job_missing',
        level: 'problem',
        of: 'pg_cron jobs',
        meaning: 'expired data is not being deleted: schedule these jobs (docs/deploy.md)',
        count: missing.length,
        ids: missing,
      });
    }

    return findings;
  });
}

async function main(): Promise<void> {
  const config = poolConfigFor(migrationDatabaseUrl(process.env), { max: 1 });
  const pool = new pg.Pool(config);
  try {
    // A database reached over TLS is a hosted one, where the retention jobs must exist.
    const findings = await checkConsistency(pool, { requireJobs: config.ssl !== false });
    for (const f of findings) {
      console.log(`${f.level.toUpperCase()} ${f.name}: ${f.count} (${f.of}). ${f.meaning}.`);
      console.log(`  ${f.ids.join(' ')}${f.count > f.ids.length ? ' …' : ''}`);
    }
    const problems = findings.filter(f => f.level === 'problem').length;
    console.log(`${CHECKS.length + 1} checks, ${problems} with problems.`);
    process.exitCode = problems > 0 ? 1 : 0;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(errorMessage(error));
    process.exit(2);
  });
}
