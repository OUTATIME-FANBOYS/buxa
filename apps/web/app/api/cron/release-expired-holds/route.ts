import { runScheduledJob } from '@buxa/server/holds/cronAuth';
import { getRuntime } from '@buxa/server/shared/runtime';

export const dynamic = 'force-dynamic';

/**
 * Scheduled job: releases the expired seat holds in every camp and promotes the waitlists. Expired holds already stop counting, so
 * this only tidies the table. Called by Vercel Cron with the CRON_SECRET bearer token (see docs/deploy.md).
 */
export async function GET(request: Request): Promise<Response> {
  const runtime = getRuntime();

  return runScheduledJob(request, runtime.config.cronSecret, () =>
    runtime.services.seatHolds.releaseExpiredHoldsEverywhere(),
  );
}
