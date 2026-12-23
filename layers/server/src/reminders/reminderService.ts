import type { InviteEmailSender } from '../invites/email/InviteEmailSender';
import { reminderEmail } from './reminderEmail';
import { checkReminderBody, dueReminders, type ReminderStatus } from './reminderRules';
import type { ReminderRepository } from './ReminderRepository';

/*
 * Session reminders: schedule, preview and the job. Every function takes `enabled` (from REMINDERS_ENABLED through the config) and the
 * clock as input. With the flag off, nothing is written and nothing is sent. The job is idempotent: it claims each (reminder,
 * recipient, session) before it sends, so a second run finds the claim and sends nothing.
 */

export interface ReminderDeps {
  repo: ReminderRepository;
  /** The shared email sender (layers/server/src/invites/email). Returns the provider's message id. */
  mailer: InviteEmailSender;
  enabled: boolean;
}

export class RemindersDisabledError extends Error {
  constructor() {
    super('Session reminders are not enabled.');
    this.name = 'RemindersDisabledError';
  }
}

function requireEnabled(deps: ReminderDeps): void {
  if (!deps.enabled) {
    throw new RemindersDisabledError();
  }
}

/** Saves a reminder for a session. Refuses a body that names a camper or a medical detail (see checkReminderBody). */
export async function scheduleReminder(
  deps: ReminderDeps,
  input: { sessionId: string; body: string; sendAt: Date },
): Promise<{ reminderId: string; status: ReminderStatus }> {
  requireEnabled(deps);
  const names = await deps.repo.sessionCamperNames(input.sessionId);
  const check = checkReminderBody(input.body, names);
  if (!check.ok) {
    throw new Error(check.reason);
  }
  const record = await deps.repo.createReminder({ sessionId: input.sessionId, body: input.body, sendAt: input.sendAt });

  return { reminderId: record.id, status: record.status };
}

export interface ReminderPreview {
  subject: string;
  html: string;
  text: string;
  /** How many families this reminder would go to. No address or name is returned. */
  recipientCount: number;
}

/**
 * Renders the email a reminder would send, without sending it. The preview shows the same email every recipient gets. It carries
 * no address, no child name and no guardian name, and it does not touch the send records.
 */
export async function previewReminder(deps: ReminderDeps, reminderId: string): Promise<ReminderPreview> {
  requireEnabled(deps);
  const reminder = await deps.repo.findReminder(reminderId);
  if (!reminder) {
    throw new Error('The reminder does not exist in this camp.');
  }
  const recipients = await deps.repo.sessionRecipients(reminder.sessionId);
  const email = reminderEmail({
    sessionName: reminder.sessionName,
    sessionStartsAt: reminder.sessionStartsAt,
    body: reminder.body,
  });

  return { subject: email.subject, html: email.html, text: email.text, recipientCount: recipients.length };
}

export type ReminderRunResult =
  { status: 'disabled' } | { status: 'ran'; reminders: number; sent: number; skipped: number; failed: number };

/**
 * The job entry point. Sends every reminder that is due at `now`, once per recipient. A send that was already claimed (by an earlier
 * run, or by a run still in progress) is skipped. A send that fails is recorded as failed and is not retried by this job; staff see it
 * on the reminder. Only the provider's message id and the status are stored.
 */
export async function runDueReminders(deps: ReminderDeps, now: Date): Promise<ReminderRunResult> {
  if (!deps.enabled) {
    return { status: 'disabled' };
  }
  const due = dueReminders(await deps.repo.listScheduled(), now);
  let sent = 0;
  let skipped = 0;
  let failed = 0;

  for (const reminder of due) {
    const recipients = await deps.repo.sessionRecipients(reminder.sessionId);
    const email = reminderEmail({
      sessionName: reminder.sessionName,
      sessionStartsAt: reminder.sessionStartsAt,
      body: reminder.body,
    });

    for (const recipient of recipients) {
      const key = { reminderId: reminder.id, personId: recipient.personId, sessionId: reminder.sessionId };
      const claimed = await deps.repo.claimSend(key);
      if (!claimed) {
        skipped += 1;
        continue;
      }
      try {
        const result = await deps.mailer.send({
          to: recipient.email,
          subject: email.subject,
          text: email.text,
          html: email.html,
        });
        await deps.repo.finishSend(key, { status: 'sent', providerMessageId: result.providerMessageId });
        sent += 1;
      } catch {
        // The error text is not stored: the sender's messages can carry provider detail.
        await deps.repo.finishSend(key, { status: 'failed', providerMessageId: null });
        failed += 1;
      }
    }

    await deps.repo.markSent(reminder.id, now);
  }

  return { status: 'ran', reminders: due.length, sent, skipped, failed };
}
