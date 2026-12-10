/**
 * Seeds mock staff boards into a development camp, through the same service the screens use. Run with `npm run seed:boards`.
 * `npm run seed:boards:reset` deletes the rows this seed created (and only those) and stops there; it does not seed again.
 *
 *   --camp=<slug>             the camp to seed (required when there is more than one camp)
 *   --owner=<email>           the owner to act as (default: the first owner of the camp, by email)
 *   --reset                   delete the seed's rows instead of seeding
 *   --dry-run                 with --reset: print what would be deleted and delete nothing
 *   --yes                     with --reset: skip the RESET question (for a run without a terminal)
 *   --allow-non-development   allow a database that is not on this machine. Without it, the script refuses.
 *
 * Reads DATABASE_URL (the app's login, which row-level security applies to) and MIGRATION_DATABASE_URL (the migration login, used to
 * tag and delete the seed's rows). Neither URL is printed.
 */
import pg from 'pg';
import { checkSeedTarget } from './seed-boards/guard';
import { SEED_MARKER } from './seed-boards/data';

interface Options {
  campSlug?: string;
  ownerEmail?: string;
  reset: boolean;
  dryRun: boolean;
  yes: boolean;
  allowNonDevelopment: boolean;
}

const VALUE_FLAGS: Record<string, 'campSlug' | 'ownerEmail'> = { '--camp': 'campSlug', '--owner': 'ownerEmail' };
const SWITCHES: Record<string, keyof Options> = {
  '--reset': 'reset',
  '--dry-run': 'dryRun',
  '--yes': 'yes',
  '--allow-non-development': 'allowNonDevelopment',
};

export function parseArgs(argv: readonly string[]): Options {
  const options: Options = { reset: false, dryRun: false, yes: false, allowNonDevelopment: false };
  for (const arg of argv) {
    const [flag, value] = arg.split('=', 2);
    const key = SWITCHES[flag];
    if (key !== undefined && value === undefined) {
      (options as unknown as Record<string, boolean>)[key] = true;
      continue;
    }
    const valueKey = VALUE_FLAGS[flag];
    if (valueKey !== undefined && value) {
      options[valueKey] = value;
      continue;
    }
    throw new Error(`Unknown or incomplete option: ${flag}`);
  }
  if (options.dryRun && !options.reset) {
    throw new Error('--dry-run is only for --reset.');
  }

  return options;
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const urls = { app: process.env.DATABASE_URL, migration: process.env.MIGRATION_DATABASE_URL };
  const check = checkSeedTarget(urls, process.env, options.allowNonDevelopment);
  if (!check.ok) {
    console.error(`Refusing to run: ${check.reason}`);
    process.exitCode = 1;

    return;
  }
  if (options.allowNonDevelopment) {
    console.warn(
      'WARNING: --allow-non-development is set. This run may write to a database that is not a development one.',
    );
  }
  const app = new pg.Pool({ connectionString: urls.app, max: 2 });
  const owner = new pg.Pool({ connectionString: urls.migration, max: 2 });
  try {
    if (options.reset) {
      await reset(owner, options);
    } else {
      await seed(app, owner, options);
    }
  } finally {
    await Promise.all([app.end(), owner.end()]);
  }
}

async function seed(app: pg.Pool, owner: pg.Pool, options: Options): Promise<void> {
  // Imported after the guard, so a refusal never loads the server code.
  const { prepareBoardSeed, writeBoardSeed } = await import('./seed-boards/seed');
  const prepared = await prepareBoardSeed(
    { app, owner },
    { campSlug: options.campSlug, ownerEmail: options.ownerEmail },
  );
  const { plan } = prepared;
  console.log(`Camp: ${plan.camp.name} (${plan.camp.slug}). Acting as ${plan.owner.email}.`);
  console.log('The seed will insert:');
  for (const board of plan.boards) {
    console.log(
      `  board "${board.name}": ${board.columns} columns, ${board.tasks} tasks, ${board.subtasks} subtasks, ${board.comments} comments`,
    );
    console.log(`    members: ${board.members.join(', ') || 'none'}`);
  }
  const t = plan.totals;
  console.log(
    `Total: ${t.boards} boards, ${t.columns} columns, ${t.tasks} tasks, ${t.subtasks} subtasks, ${t.comments} comments, ${t.members} project memberships.`,
  );
  const counts = await writeBoardSeed({ app, owner }, prepared);
  console.log(`Done. Tagged ${counts.boards} boards and their rows with the seed marker "${SEED_MARKER}".`);
}

async function reset(owner: pg.Pool, options: Options): Promise<void> {
  const { resetBoardSeed } = await import('./seed-boards/reset');
  const { confirmReset } = await import('./seed-mock/confirm');
  const plan = await resetBoardSeed(owner, { dryRun: true });
  const d = plan.deleted;
  const nothing =
    d.boards + d.tasks + d.columns + d.comments + d.subtasks + d.activity + d.members === 0 && plan.kept.boards === 0;
  if (nothing) {
    console.log('No seeded board rows found. Nothing to delete.');

    return;
  }
  console.log(
    `The reset would delete ${d.boards} boards, ${d.columns} columns, ${d.tasks} tasks, ${d.subtasks} subtasks, ${d.comments} comments, ${d.members} memberships and ${d.activity} activity lines, all tagged "${SEED_MARKER}".`,
  );
  if (plan.kept.boards > 0) {
    console.log(
      `Kept: ${plan.kept.boards} boards, ${plan.kept.columns} columns and ${plan.kept.tasks} tasks that people changed after the seed. They are not the seed's rows, so they stay.`,
    );
  }
  if (options.dryRun) {
    console.log('Dry run. Nothing was deleted.');

    return;
  }
  if (!options.yes && !(await confirmReset())) {
    console.log('Not confirmed. Nothing was deleted. (Without a terminal, pass --yes.)');
    process.exitCode = 1;

    return;
  }
  const done = await resetBoardSeed(owner, { dryRun: false });
  console.log(`Deleted ${done.deleted.boards} seeded boards and their seeded rows.`);
}

// Runs only when executed directly, so the tests can import the parser.
if (process.argv[1] && /seed-boards\.ts$/.test(process.argv[1])) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
