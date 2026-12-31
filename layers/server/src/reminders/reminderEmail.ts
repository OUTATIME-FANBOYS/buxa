import { renderEmail, type RenderedEmail } from '../email/renderEmail';

/**
 * The reminder email, built from the shared email template. The only inputs are the session's name, its first day (a calendar date held at midnight
 * UTC) and the staff body. There is no recipient name, child name or
 * contact detail as an input, so none can reach the email.
 */

export interface ReminderEmailInput {
  sessionName: string | null;
  sessionStartsAt: Date;
  body: string;
}

/** Splits the staff body into paragraphs on blank lines. Empty paragraphs are dropped. */
export function reminderParagraphs(body: string): string[] {
  return body
    .split(/\r?\n\s*\r?\n/)
    .map(part => part.trim())
    .filter(part => part !== '');
}

export function reminderEmail(input: ReminderEmailInput): RenderedEmail {
  const name = input.sessionName?.trim() || 'your session';
  const starts = input.sessionStartsAt.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  return renderEmail({
    subject: `Coming up: ${name}`,
    header: 'Buxa',
    paragraphs: [`${name} starts on ${starts}.`, ...reminderParagraphs(input.body)],
    footer: 'You received this because a child in this session is enrolled at a Buxa camp.',
  });
}
