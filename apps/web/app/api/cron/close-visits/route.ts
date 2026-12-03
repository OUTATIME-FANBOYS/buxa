import { runScheduledJob } from '@buxa/server/holds/cronAuth';
import { getRuntime } from '@buxa/server/shared/runtime';

export const dynamic = 'force-dynamic';

/**
 * Scheduled job: closes the open visits of campers at 23:00 camp time, in every camp, and tells each camp's owners and admins how
 * many were closed. Called once a day by Vercel Cron (12:00 UTC) with the CRON_SECRET bearer token (see docs/deploy.md).
 */
export async function GET(request: Request): Promise<Response> {
  const runtime = getRuntime();

  return runScheduledJob(request, runtime.config.cronSecret, () =>
    runtime.services.attendance.closeCamperVisitsEverywhere(new Date()),
  );
}
