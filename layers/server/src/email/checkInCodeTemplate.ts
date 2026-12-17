import { renderEmail, type RenderedEmail } from './renderEmail';

/**
 * The check-in code email (issue #408). It carries only what the family needs to type the code: the camp name, the code and its expiry.
 * No child, medical or guardian detail is an input, so none can reach the page.
 */
export interface CheckInCodeEmailInput {
  campName: string;
  code: string;
  expiresInMinutes: number;
  /** 'gate': the family asked at home. 'desk': a staff member asked for the code at the desk. */
  purpose: 'gate' | 'desk';
}

export function checkInCodeEmail(input: CheckInCodeEmailInput): RenderedEmail {
  const reason =
    input.purpose === 'desk'
      ? 'A staff member at the desk asked for this code so you can check in.'
      : 'You asked to check in at the gate.';

  return renderEmail({
    subject: `Your check-in code for ${input.campName}`,
    header: input.campName,
    paragraphs: [
      reason,
      `Enter this code to finish checking in. It works for ${input.expiresInMinutes} minutes.`,
      'If you did not ask for it, ignore this message.',
    ],
    code: { label: 'Your check-in code', value: input.code },
    footer: `You received this because this email address was entered for a check-in at ${input.campName}.`,
  });
}
