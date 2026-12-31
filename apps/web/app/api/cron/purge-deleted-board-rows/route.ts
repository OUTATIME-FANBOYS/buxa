import { runScheduledJob } from '@buxa/server/holds/cronAuth';
import { purgeDeletedBoardRowsEverywhere } from '@buxa/server/kanban/PgKanbanPurge';
import { getRuntime } from '@buxa/server/shared/runtime';

export const dynamic = 'force-dynamic';

/**
 * Scheduled job: removes the staff board tasks and columns that were deleted more than 30 days ago, one camp at a time, each under
 * that camp's own row-level security (see docs/security.md, section 9). It answers 503 when CRON_SECRET is not set, and 401 when
 * the bearer token is missing or wrong, so the purge can never run for anyone else. apps/web/vercel.json runs it daily, and the
 * Cloudflare Worker hourly. The answer holds counts only, never a title or a name.
 */
export async function GET(request: Request): Promise<Response> {
  const runtime = getRuntime();

  return runScheduledJob(request, runtime.config.cronSecret, () =>
    purgeDeletedBoardRowsEverywhere(runtime.pool, runtime.log),
  );
}
