'use server';

import { revalidatePath } from 'next/cache';
import { isUuid } from '@buxa/domain';
import { remindersPath } from '@buxa/shared/config/routes';
import { reminderEmail } from '../../reminders/reminderEmail';
import { checkReminderBody } from '../../reminders/reminderRules';
import { remindersContext } from './remindersContext';

export type ReminderFormState =
  | { status: 'idle' }
  | { status: 'error'; message: string }
  | { status: 'preview'; subject: string; text: string; recipients: number }
  | { status: 'scheduled' };

const text = (form: FormData, name: string): string => {
  const value = form.get(name);

  return typeof value === 'string' ? value.trim() : '';
};

/** Shows the email a reminder would send (`intent=preview`), or saves it to go out on the chosen day (`intent=schedule`). */
export async function reminderAction(_previous: ReminderFormState, form: FormData): Promise<ReminderFormState> {
  const sessionId = text(form, 'session');
  const context = await remindersContext(sessionId);
  if (!context) {
    return { status: 'error', message: 'You cannot send reminders.' };
  }
  const body = text(form, 'body');
  const check = checkReminderBody(body, await context.repo.sessionCamperNames(sessionId));
  if (!check.ok) {
    return { status: 'error', message: check.reason };
  }
  const day = text(form, 'day');
  // Midnight camp time: the first daily run on or after that moment sends it.
  const sendAt = /^\d{4}-\d{2}-\d{2}$/.test(day) ? await context.repo.startOfCampDay(day) : null;
  if (!sendAt) {
    return { status: 'error', message: 'Choose the day to send it.' };
  }

  if (text(form, 'intent') !== 'schedule') {
    const [recipients, sessionStart] = await Promise.all([
      context.repo.sessionRecipients(sessionId),
      context.repo.sessionStart(sessionId),
    ]);
    if (!sessionStart) {
      return { status: 'error', message: 'That session no longer exists.' };
    }
    const email = reminderEmail({ ...sessionStart, body });

    return { status: 'preview', subject: email.subject, text: email.text, recipients: recipients.length };
  }
  await context.repo.createReminder({ sessionId, body, sendAt });
  revalidatePath(remindersPath(sessionId));

  return { status: 'scheduled' };
}

export async function cancelReminderAction(form: FormData): Promise<void> {
  const sessionId = text(form, 'session');
  const reminderId = text(form, 'reminder');
  const context = await remindersContext(sessionId);
  if (context && isUuid(reminderId)) {
    await context.repo.cancel(reminderId);
    revalidatePath(remindersPath(sessionId));
  }
}
