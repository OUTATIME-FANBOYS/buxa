/**
 * Vercel's build command for this project (see apps/web/vercel.json).
 *
 * Migrations belong to the CI "Migrate and deploy" job (.github/workflows/ci.yml), so that this project need not hold the migration
 * login. Set MIGRATIONS_IN_CI=1 in Vercel once that job applies them: a production build then succeeds with no credential. While
 * MIGRATION_DATABASE_URL is still set here, a PRODUCTION build applies pending migrations first, and a failure fails the build, so
 * the previous deployment keeps serving. A build of the STAGING branch (`develop`) does the same when it has a migration
 * credential, so staging never runs new code on an old schema. Every other PREVIEW build (a pull request) never touches the schema.
 */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { errorMessage, migrate, migrationDatabaseUrl, poolConfigFor } from '@buxa/db';

const webDir = fileURLToPath(new URL('../apps/web', import.meta.url));
const env = (name: string) => process.env[name]?.trim() || undefined;

/** The branch whose preview builds are the staging site. */
export const STAGING_BRANCH = 'develop';

/**
 * Whether this build applies migrations. `required`: a missing credential fails the build (production), unless CI applies them. `when-configured`: the
 * staging branch migrates when its environment carries the credential, and says so loudly when it does not. `skip`: pull-request
 * previews and everything else, which run unreviewed code and never get the credential.
 */
export type MigrationMode = 'required' | 'when-configured' | 'skip';

export function migrationModeFor(vercelEnv: string | undefined, branch: string | undefined): MigrationMode {
  if (vercelEnv === 'production') {
    return 'required';
  }

  return vercelEnv === 'preview' && branch === STAGING_BRANCH ? 'when-configured' : 'skip';
}

export async function applyMigrations(): Promise<string[]> {
  const mode = migrationModeFor(env('VERCEL_ENV'), env('VERCEL_GIT_COMMIT_REF'));
  if (mode === 'skip') {
    console.log('Migrations: skipped (only production and the staging branch change the database schema)');

    return [];
  }
  if (mode === 'when-configured' && !env('MIGRATION_DATABASE_URL')) {
    console.warn(
      `Migrations: NOT applied. The ${STAGING_BRANCH} build has no MIGRATION_DATABASE_URL, so staging may run on an old schema (docs/deploy.md).`,
    );

    return [];
  }
  if (mode === 'required' && !env('MIGRATION_DATABASE_URL') && env('MIGRATIONS_IN_CI') === '1') {
    console.log('Migrations: applied by the CI job before this build, not here.');

    return [];
  }
  // Only the migration login applies schema changes. DATABASE_URL (the restricted runtime login) is never used here.
  const url = migrationDatabaseUrl(process.env);
  const pool = new pg.Pool(poolConfigFor(url));
  try {
    const applied = await migrate(pool);
    console.log(applied.length ? `Migrations applied: ${applied.join(', ')}` : 'Migrations: up to date');

    return applied;
  } finally {
    await pool.end();
  }
}

export async function main(): Promise<void> {
  await applyMigrations();
  if (process.argv.includes('--migrate-only')) {
    return;
  }
  const build = spawnSync('npx', ['next', 'build'], { cwd: webDir, stdio: 'inherit' });
  if (build.status !== 0) {
    throw new Error('next build failed.');
  }
}

const isEntry = Boolean(process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url));
if (isEntry) {
  main().catch(error => {
    console.error(errorMessage(error));
    process.exit(1);
  });
}
