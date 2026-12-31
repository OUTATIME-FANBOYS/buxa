import { runScheduledJob } from '@buxa/server/holds/cronAuth';
import { selectInviteEmailSender } from '@buxa/server/invites/email/InviteEmailSender';
import { sendDueRemindersEverywhere } from '@buxa/server/reminders/sendDueReminders';
import { getRuntime } from '@buxa/server/shared/runtime';

export const dynamic = 'force-dynamic';

/**
 * Scheduled job: sends the session reminders that are due. Does nothing unless REMINDERS_ENABLED is 1, and a second run sends
 * nothing twice. Called by Vercel Cron with the CRON_SECRET bearer token (see docs/deploy.md).
 */
export async function GET(request: Request): Promise<Response> {
  const { pool, config } = getRuntime();

  return runScheduledJob(request, config.cronSecret, () =>
    sendDueRemindersEverywhere({
      pool,
      mailer: selectInviteEmailSender(process.env),
      // With no provider the sender only pretends, so in production the reminders wait instead of being marked sent.
      enabled: config.remindersEnabled && (config.env !== 'production' || Boolean(process.env.RESEND_API_KEY?.trim())),
      now: new Date(),
    }),
  );
}
