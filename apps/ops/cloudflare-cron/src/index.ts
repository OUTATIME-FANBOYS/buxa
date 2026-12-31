/**
 * Calls the Buxa web app's scheduled routes hourly: the 23:00 check-out and the release of expired seat holds.
 *
 * Vercel Hobby allows only daily cron jobs, which is why this Worker drives the schedule (see README.md).
 */

export interface Env {
  /** Plain variable from wrangler.toml, for example https://buxa.app. Only the origin is used. */
  CAMP_URL: string;
  /** Secret set with `wrangler secret put CRON_SECRET`. Same value as Production CRON_SECRET in Vercel. */
  CRON_SECRET: string;
}

// Each route is safe to run more often than needed: a visit is closed once and an expired hold is released once.
const ROUTE_PATHS = ['/api/cron/close-visits', '/api/cron/release-expired-holds'];
const MAX_LOGGED_BODY = 300;

/** Calls one scheduled route and logs the outcome. Throws when the route does not answer with success. */
async function run(path: string, env: Env): Promise<void> {
  const response = await fetch(new URL(path, env.CAMP_URL), {
    method: 'GET',
    headers: { Authorization: `Bearer ${env.CRON_SECRET}` },
  });
  // Both routes answer with counts, or with short JSON such as {"error":"..."}; neither contains the secret or personal data.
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
    // One route failing must not stop the other; the run is still marked failed.
    const results = await Promise.allSettled(ROUTE_PATHS.map(path => run(path, env)));
    const failed = results.find(r => r.status === 'rejected');
    if (failed) {
      throw failed.reason;
    }
  },
} satisfies ExportedHandler<Env>;
