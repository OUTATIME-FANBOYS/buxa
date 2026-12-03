/**
 * Seeds "Camp Birchwood" into a REMOTE database (staging Supabase). Run with `npm run seed:remote`, or add --reset to clear the
 * camp's mock people and seed again. --owner-email, --admin-email, --staff-email and --viewer-email make existing accounts members
 * (only when the camp is first created). The URL comes only from SEED_REMOTE_DATABASE_URL (apps/web/.env.local), never DATABASE_URL,
 * so the app's own database cannot be seeded by accident.
 *
 * Before anything is written, the command prints the host and asks you to type it. Use the migration (owner) login for the URL:
 * the seed writes through the services, and the baseline grants the app role to that login. --yes is not accepted here.
 * Accounts that have signed in (such as your teacher login) are kept by a reset; only the mock people are deleted.
 */
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { askLine, confirmReset } from './seed-mock/confirm';
import { hostConfirmed, remoteHost } from './seed-mock/remoteTarget';
import type { SeedOptions } from './seed-mock/run';

async function main(): Promise<void> {
  const { parseArgs } = await import('./seed-mock');
  const cli = parseArgs(process.argv.slice(2));
  if (cli.yes) {
    throw new Error('The remote seed does not accept --yes: a remote reset is always confirmed by typing.');
  }
  const { reset, ...accounts } = cli;
  const url = process.env.SEED_REMOTE_DATABASE_URL;
  const host = remoteHost(url);
  const typed = await askLine(`This writes to the REMOTE database ${host}. Type the host to continue: `);
  if (!hostConfirmed(typed, host)) {
    console.log('Not confirmed. Nothing was written.');
    process.exitCode = 1;

    return;
  }

  const { seedMock } = await import('./seed-mock/run');
  const { planReset } = await import('./seed-mock/reset');
  const { describeReset } = await import('./seed-mock/resetText');
  const { describeClasses } = await import('./seed-mock');
  // Remote databases require TLS with certificate checks on. A project CA file (SEED_REMOTE_CA_FILE, from the Supabase dashboard) is
  // used when the default certificate list does not trust the server.
  const caFile = process.env.SEED_REMOTE_CA_FILE;
  const ssl = caFile ? { ca: await readFile(caFile, 'utf8'), rejectUnauthorized: true } : { rejectUnauthorized: true };
  const pool = new pg.Pool({ connectionString: url, max: 2, ssl });
  try {
    if (reset) {
      const plan = await planReset(pool);
      if (plan !== null) {
        console.log(describeReset(plan, `the remote database ${host}`));
        if (!(await confirmReset())) {
          console.log('Not confirmed. Nothing was deleted.');
          process.exitCode = 1;

          return;
        }
      }
    }
    const options: SeedOptions = {
      owner: accounts.owner,
      admin: accounts.admin,
      staff: accounts.staff,
      viewer: accounts.viewer,
      reset,
      developerEmail: process.env.SEED_OWNER_EMAIL || undefined,
    };
    const result = await seedMock(pool, options);
    if (result.status === 'already-seeded') {
      console.log(`Camp Birchwood is already seeded on ${host}. Run \`npm run seed:remote -- --reset\` to rebuild it.`);
    } else {
      const c = result.counts;
      console.log(
        `Camp Birchwood seeded on ${host}: ${c.people} people, ${c.households} households, ${c.memberships} memberships, ${c.badges} badges, ${c.checkIns} check-ins.`,
      );
    }
    console.log(describeClasses(result.classes));
  } finally {
    await pool.end();
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
