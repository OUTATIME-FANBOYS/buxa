import { checkCronSecret } from '@buxa/server/holds/cronAuth';
import { purgeDeletedBoardRowsEverywhere } from '@buxa/server/kanban/PgKanbanPurge';
import { getRuntime } from '@buxa/server/shared/runtime';

export const dynamic = 'force-dynamic';

/**
 * Scheduled job: removes the staff board tasks and columns that were deleted more than 30 days ago, one camp at a time, each under
 * that camp's own row-level security (see docs/security.md, section 9). It answers 401 to every request that does not carry the
 * CRON_SECRET bearer token, including when the variable is not set, so the purge can never run for anyone else. The answer holds
 * counts only, never a title or a name.
 */
export async function GET(request: Request): Promise<Response> {
  const runtime = getRuntime();
  const check = checkCronSecret(request.headers.get('authorization'), runtime.config.cronSecret);
  if (!check.ok) {
    return Response.json({ error: 'The cron secret is missing or does not match.' }, { status: 401 });
  }

  const totals = await purgeDeletedBoardRowsEverywhere(runtime.pool, runtime.log);

  return Response.json(totals);
}
