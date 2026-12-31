/**
 * Calls the Buxa web app's scheduled routes hourly: the 23:00 check-out, the release of expired seat holds and the purge of
 * deleted board rows.
 *
 * Vercel Hobby allows only daily cron jobs, which is why this Worker drives the schedule (see README.md).
 */

export interface Env {
  /** Plain variable from wrangler.toml, for example https://buxa.app. Only the origin is used. */
  CAMP_URL: string;
  /** Secret set with `wrangler secret put CRON_SECRET`. Same value as Production CRON_SECRET in Vercel. */
  CRON_SECRET: string;
}

// Each route is safe to run more often than needed: a visit is closed once, a hold released once and a row purged once.
const ROUTE_PATHS = [
  '/api/cron/close-visits',
  '/api/cron/release-expired-holds',
  '/api/cron/purge-deleted-board-rows',
];
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);
const MAX_LOGGED_BODY = 300;

/** Calls one scheduled route and logs the outcome. Throws when the route does not answer with success. */
async function run(path: string, env: Env): Promise<void> {
  const url = new URL(path, env.CAMP_URL);
  // The secret travels only over HTTPS (plain HTTP is for a local `wrangler dev` run), and never to a redirect target.
  if (url.protocol !== 'https:' && !LOCAL_HOSTS.has(url.hostname)) {
    throw new Error('CAMP_URL must be an https:// address');
  }
  const response = await fetch(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${env.CRON_SECRET}` },
    redirect: 'manual',
  });
  // The routes answer with counts, or with short JSON such as {"error":"..."}; neither contains the secret or personal data.
  const body = (await response.text()).slice(0, MAX_LOGGED_BODY);

  if (!response.ok) {
    console.error(`${path} failed: status=${response.status} body=${body}`);
    throw new Error(`${path} answered HTTP ${response.status}`);
  }

  // eslint-disable-next-line no-console -- a Worker's console output is what `wrangler tail` shows; this is the run record
  console.log(`${path} ok: status=${response.status} body=${body}`);
}

export default {
  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    // One route failing must not stop the others; the run is still marked failed.
    const results = await Promise.allSettled(ROUTE_PATHS.map(path => run(path, env)));
    const failed = results.find(r => r.status === 'rejected');
    if (failed) {
      throw failed.reason;
    }
  },
} satisfies ExportedHandler<Env>;
