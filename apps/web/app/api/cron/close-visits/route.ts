import { checkCronSecret } from '@buxa/server/holds/cronAuth';
import { getRuntime } from '@buxa/server/runtime';

export const dynamic = 'force-dynamic';

/**
 * Scheduled job: closes the open visits of campers at 23:00 camp time, in every camp, and tells each camp's owners and admins how
 * many were closed. Called once a day by Vercel Cron (12:00 UTC) with the CRON_SECRET bearer token (see docs/deploy.md).
 */
export async function GET(request: Request): Promise<Response> {
  const runtime = getRuntime();
  const check = checkCronSecret(request.headers.get('authorization'), runtime.config.cronSecret);
  if (!check.ok) {
    return Response.json({ error: check.message }, { status: check.status });
  }
  const sweep = await runtime.services.attendance.closeCamperVisitsEverywhere(new Date());

  return Response.json(sweep);
}
