import { runScheduledJob } from '@buxa/server/holds/cronAuth';
import { getRuntime } from '@buxa/server/shared/runtime';

export const dynamic = 'force-dynamic';

/**
 * Scheduled job: deletes the assistant chats started more than 30 days ago, in every camp. The app already hides them from that
 * moment. Called once a day by Vercel Cron with the CRON_SECRET bearer token (see docs/deploy.md).
 */
export async function GET(request: Request): Promise<Response> {
  const runtime = getRuntime();

  return runScheduledJob(request, runtime.config.cronSecret, async () => ({
    removed: await runtime.services.assistant.chats.removeExpired(),
  }));
}
