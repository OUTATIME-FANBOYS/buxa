import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool, PoolClient } from 'pg';
import { errorMessage } from './errors';

/** The .sql files live next to this package. */
const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

/**
 * The migration login's URL. It is the only database URL that may change the schema, and the only one that may bypass
 * row-level security, so there is no fallback to DATABASE_URL (the app's restricted login). Throws when it is not set.
 */
export function migrationDatabaseUrl(env: Record<string, string | undefined>): string {
  const url = env.MIGRATION_DATABASE_URL?.trim();
  if (!url) {
    throw new Error(
      'MIGRATION_DATABASE_URL is not set. Migrations need the migration login (see docs/deploy.md). DATABASE_URL is not used for them.',
    );
  }

  return url;
}

/**
 * The baseline is recorded under one name in every history. A database that recorded it from an earlier history and stopped
 * before the v0.6.0 schema would skip the squashed file and be left short, so it is refused. `orgs.assistant_switches` is the
 * last thing that history added.
 */
async function assertBaselineComplete(c: PoolClient): Promise<void> {
  const last = await c.query(
    `SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'orgs' AND column_name = 'assistant_switches'`,
  );
  if (last.rowCount === 0) {
    throw new Error(
      'This database stopped before the v0.6.0 schema. Run the v0.6.0-release migrations on it first, or rebuild it (see docs/deploy.md).',
    );
  }
}

/** Applies any migration files not yet recorded, in filename order, each in its own transaction. */
export async function migrate(pool: Pool): Promise<string[]> {
  const c = await pool.connect();
  const applied: string[] = [];
  try {
    await c.query('SELECT pg_advisory_lock(727274)'); // two deploys must not migrate at once
    await c.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, at timestamptz NOT NULL DEFAULT now())',
    );
    const done = new Set((await c.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map(r => r.name));
    if (done.has('0001_baseline.sql')) {
      await assertBaselineComplete(c);
    }
    for (const file of readdirSync(DIR)
      .filter(f => f.endsWith('.sql'))
      .sort()) {
      if (done.has(file)) {
        continue;
      }
      try {
        await c.query('BEGIN');
        await c.query(readFileSync(join(DIR, file), 'utf8'));
        await c.query('INSERT INTO schema_migrations(name) VALUES ($1)', [file]);
        await c.query('COMMIT');
        applied.push(file);
      } catch (e) {
        await c.query('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${errorMessage(e)}`);
      }
    }
  } finally {
    await c.query('SELECT pg_advisory_unlock(727274)').catch(() => {});
    c.release();
  }

  return applied;
}
