/**
 * Calls the 23:00 check-out route of the Buxa web app every 10 minutes.
 *
 * The route is idempotent: a camper visit is closed once, so running it more often than needed is safe.
 * Vercel Hobby allows only daily cron jobs, which is why this Worker drives the schedule (see README.md).
 */

export interface Env {
  /** Plain variable from wrangler.toml, for example https://buxa.app. Only the origin is used. */
  CAMP_URL: string;
  /** Secret set with `wrangler secret put CRON_SECRET`. Same value as Production CRON_SECRET in Vercel. */
  CRON_SECRET: string;
}

const ROUTE_PATH = '/api/cron/close-visits';
const MAX_LOGGED_BODY = 300;

/** Reads the `closed` count from the route's JSON body, if the body has one. */
function closedCountOf(body: unknown): number | undefined {
  if (typeof body !== 'object' || body === null || !('closed' in body)) {
    return undefined;
  }
  const closed = body.closed;

  return typeof closed === 'number' ? closed : undefined;
}

export default {
  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    const url = new URL(ROUTE_PATH, env.CAMP_URL);
    const response = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${env.CRON_SECRET}` },
    });
    const text = await response.text();

    let closed: number | undefined;
    try {
      closed = closedCountOf(JSON.parse(text));
    } catch {
      closed = undefined;
    }

    if (!response.ok) {
      // The body of an error answer is short JSON such as {"error":"..."}; it never contains the secret.
      console.error(`close-visits failed: status=${response.status} body=${text.slice(0, MAX_LOGGED_BODY)}`);
      throw new Error(`close-visits answered HTTP ${response.status}`);
    }

    // eslint-disable-next-line no-console -- a Worker's console output is what `wrangler tail` shows; this is the run record
    console.log(`close-visits ok: status=${response.status} closed=${closed ?? 'n/a'}`);
  },
} satisfies ExportedHandler<Env>;
