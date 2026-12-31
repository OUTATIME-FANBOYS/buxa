/*
 * A morning rush against the Load Test Camp (npm run seed:load first): many staff at once, opening Home and On site, searching for
 * people and checking them in and out. It calls the same code the pages call, over the app's own connection pool, so it measures
 * the data layer; rendering and the network to a hosted database are not in the numbers. Local databases only.
 *
 *   npm run load:test                          20 users for 30 seconds
 *   LOAD_USERS=50 LOAD_SECONDS=60 npm run load:test
 *
 * Check-ins are written to the load camp (each is checked out again). LOAD_WRITES=off makes it read only.
 */
import { parseOnSiteQuery } from '../../layers/shared/src/attendance/onSiteQuery';
import pg from 'pg';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { assertLocalDatabase } from '../seed-mock/guard';

const camp = vi.hoisted(() => ({ id: '' }));

// The one thing a request has that a script does not: the cookie naming the camp.
vi.mock('next/headers', () => ({
  cookies: () => Promise.resolve({ get: (name: string) => (name === 'buxa-camp' ? { value: camp.id } : undefined) }),
}));

try {
  process.loadEnvFile('apps/web/.env.local');
} catch {
  // No file: the variables come from the shell.
}
assertLocalDatabase(process.env.DATABASE_URL);

const USERS = Number(process.env.LOAD_USERS ?? 20);
const SECONDS = Number(process.env.LOAD_SECONDS ?? 30);
/** How long a person looks at a screen before the next action. */
const THINK_MS = Number(process.env.LOAD_THINK_MS ?? 1000);
const WRITES = process.env.LOAD_WRITES !== 'off';
const SEARCHES = ['ava', 'noah', 'bennett', 'mia', 'okafor', 'ru', 'vance', 'kai'];

const { getRuntime } = await import('../../layers/server/src/shared/runtime');
const { getHomeData } = await import('../../layers/server/src/composers/home/getHomeData');

const runtime = getRuntime();
let statements = 0;
const originalQuery = pg.Client.prototype.query;
pg.Client.prototype.query = function (this: pg.Client, ...args: unknown[]) {
  statements += 1;

  return (originalQuery as (...a: unknown[]) => unknown).apply(this, args);
} as typeof pg.Client.prototype.query;

afterAll(async () => {
  pg.Client.prototype.query = originalQuery;
  await runtime.pool.end();
});

/** Who the load runs as (an owner of the load camp), and the people it checks in. */
async function setUp() {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const found = await db.query<{
    org: string;
    id: string;
    email: string;
    name: string;
    first_name: string;
    last_name: string | null;
  }>(
    `SELECT o.id AS org, u.id, u.email, u.name, u.first_name, u.last_name
       FROM orgs o
       JOIN org_members m ON m.org_id = o.id AND m.role = 'owner'
       JOIN users u ON u.id = m.user_id
      WHERE o.slug = 'load-test-camp'
      ORDER BY (u.email LIKE '%@load.example.test'), u.email
      LIMIT 1`,
  );
  const me = found.rows[0];
  if (!me) {
    throw new Error('No Load Test Camp. Run: npm run seed:load -- --owner <your email>');
  }
  // Adults who are not on site, so checking them out needs no collector.
  const adults = await db.query<{ id: string }>(
    `SELECT p.id FROM people p
      WHERE p.org_id = $1 AND p.archived_at IS NULL AND p.date_of_birth < current_date - interval '19 years'
        AND NOT EXISTS (SELECT 1 FROM check_ins c WHERE c.person_id = p.id AND c.checked_out_at IS NULL)
      LIMIT $2`,
    [me.org, USERS * 2],
  );
  const session = await db.query<{ id: string }>(
    `SELECT id FROM sessions WHERE org_id = $1 AND current_date BETWEEN starts_on AND ends_on LIMIT 1`,
    [me.org],
  );
  await db.end();
  camp.id = me.org;

  return { me, adults: adults.rows.map(r => r.id), sessionId: session.rows[0]?.id };
}

type Action = 'Home' | 'On site' | 'Search people' | 'Check in and out';

const percentile = (sorted: readonly number[], p: number): number =>
  sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe('morning rush', () => {
  it(`${USERS} users for ${SECONDS} s`, async () => {
    const { me, adults, sessionId } = await setUp();
    const memberships = await runtime.repositories.users.membershipsOf(me.id);
    const session = {
      user: {
        id: me.id,
        email: me.email,
        name: me.name,
        firstName: me.first_name,
        lastName: me.last_name,
        clockFormat: null,
      },
      memberships,
    };
    const actor = { userId: me.id, orgId: camp.id, role: 'owner' as const };
    const { attendance, people } = runtime.services;

    const actions: Record<Action, (user: number, turn: number) => Promise<unknown>> = {
      Home: () => getHomeData(session),
      'On site': () => attendance.onSitePage(actor, parseOnSiteQuery({})),
      'Search people': (user, turn) => people.list(actor, { query: SEARCHES[(user + turn) % SEARCHES.length] }),
      'Check in and out': async user => {
        const personId = adults[user % adults.length];
        const arrived = await attendance.checkIn(actor, {
          personId,
          sessionId,
          method: 'manual',
          overrideReason: 'load test',
        });
        if (arrived.ok) {
          await attendance.checkOut(actor, { personId, overrideReason: 'load test' });
        }
      },
    };

    // What one of each costs alone, before the rush.
    const alone: Partial<Record<Action, { ms: number; statements: number }>> = {};
    for (const name of Object.keys(actions) as Action[]) {
      if (name === 'Check in and out' && !WRITES) {
        continue;
      }
      await actions[name](0, 0);
      statements = 0;
      const started = performance.now();
      await actions[name](0, 0);
      alone[name] = { ms: Math.round(performance.now() - started), statements };
    }

    // Out of every ten actions: one Home, three On site, three searches, three check-ins.
    const mix: Action[] = WRITES
      ? [
          'Home',
          'On site',
          'Search people',
          'Check in and out',
          'On site',
          'Search people',
          'Check in and out',
          'On site',
          'Search people',
          'Check in and out',
        ]
      : ['Home', 'On site', 'Search people', 'On site', 'Search people', 'On site', 'Search people'];
    const times = new Map<Action, number[]>();
    const failures = new Map<string, number>();
    const until = Date.now() + SECONDS * 1000;

    await Promise.all(
      Array.from({ length: USERS }, async (_, user) => {
        await pause((user / USERS) * THINK_MS);
        for (let turn = 0; Date.now() < until; turn += 1) {
          const name = mix[(user + turn) % mix.length];
          const started = performance.now();
          try {
            await actions[name](user, turn);
            times.set(name, [...(times.get(name) ?? []), performance.now() - started]);
          } catch (error) {
            const key = `${name}: ${error instanceof Error ? error.message : String(error)}`;
            failures.set(key, (failures.get(key) ?? 0) + 1);
          }
          await pause(THINK_MS);
        }
      }),
    );

    const rows = [...times].map(([name, ms]) => {
      const sorted = [...ms].sort((a, b) => a - b);

      return {
        action: name,
        done: sorted.length,
        'alone ms': alone[name]?.ms,
        'alone statements': alone[name]?.statements,
        'p50 ms': Math.round(percentile(sorted, 50)),
        'p95 ms': Math.round(percentile(sorted, 95)),
        'max ms': Math.round(sorted.at(-1) ?? 0),
      };
    });
    console.table(rows);
    console.log('failures:', failures.size === 0 ? 'none' : Object.fromEntries(failures));
    expect(rows.length).toBeGreaterThan(0);
  });
});
