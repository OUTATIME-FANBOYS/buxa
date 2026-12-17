/*
 * The pure rules for session reminders (docs/phases/06-comms-extras.md, decisions 4 and 5). Nothing here reads the clock, touches the
 * database or sends mail. Every function takes the instant it needs, so a test can say exactly when a reminder is due.
 */

export type ReminderStatus = 'scheduled' | 'sent' | 'cancelled';

export interface ScheduledReminder {
  id: string;
  status: ReminderStatus;
  sendAt: Date;
}

const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_REMINDER_BODY_LENGTH = 2000;

/** The time a reminder is sent: a number of whole days before the session starts. Pure: the start time is an input. */
export function sendAtDaysBefore(sessionStartsAt: Date, daysBefore: number): Date {
  if (!Number.isInteger(daysBefore) || daysBefore < 0) {
    throw new Error('A reminder is sent a whole number of days before the session, zero or more.');
  }

  return new Date(sessionStartsAt.getTime() - daysBefore * DAY_MS);
}

/** True when a reminder is still scheduled and its send time has arrived at `now` (inclusive). Cancelled and sent ones are never due. */
export function isReminderDue(reminder: ScheduledReminder, now: Date): boolean {
  return reminder.status === 'scheduled' && reminder.sendAt.getTime() <= now.getTime();
}

/** The reminders that should be sent at `now`, in send-time order. The input is not changed. */
export function dueReminders<T extends ScheduledReminder>(reminders: readonly T[], now: Date): T[] {
  return reminders
    .filter(reminder => isReminderDue(reminder, now))
    .sort((a, b) => a.sendAt.getTime() - b.sendAt.getTime());
}

/*
 * The body rule. Staff write the "what to bring" text as free text, so the body is not parsed for meaning. It is refused at save when
 * it names a camper in the session or uses a medical word, because a message to every family in a session is the wrong place for
 * either. Staff still write what to bring; a medical note stays on the child's record.
 */

const MEDICAL_WORDS =
  /\b(allerg\w*|medic(?:al|ation|ine|ines)?|diagnos\w*|asthma\w*|epilep\w*|seizure\w*|diabet\w*|insulin|epi-?pen|prescri\w*|injur\w*|doctor\w*|hospital\w*)\b/i;

export type ReminderBodyCheck = { ok: true } | { ok: false; reason: string };

/** Escapes a string for use inside a RegExp. */
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Checks a reminder body before it is saved. `camperNames` are the given and family names of the session's campers. Names shorter
 * than two letters are ignored, so a short name such as "Al" does not refuse ordinary words.
 */
export function checkReminderBody(body: string, camperNames: readonly string[]): ReminderBodyCheck {
  const trimmed = body.trim();
  if (trimmed === '') {
    return { ok: false, reason: 'The reminder needs a body.' };
  }
  if (body.length > MAX_REMINDER_BODY_LENGTH) {
    return { ok: false, reason: `The reminder body is longer than ${MAX_REMINDER_BODY_LENGTH} characters.` };
  }
  if (MEDICAL_WORDS.test(body)) {
    return {
      ok: false,
      reason: 'The reminder names a medical detail. Keep medical notes on the child record, not in a reminder.',
    };
  }
  for (const name of camperNames) {
    const word = name.trim();
    if (word.length < 2) {
      continue;
    }
    if (new RegExp(`(^|[^\\p{L}])${escapeRegExp(word)}($|[^\\p{L}])`, 'iu').test(body)) {
      return {
        ok: false,
        reason: 'The reminder names a camper in this session. Write the reminder for families, without child names.',
      };
    }
  }

  return { ok: true };
}
