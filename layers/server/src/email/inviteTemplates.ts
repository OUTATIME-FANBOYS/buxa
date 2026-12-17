import { renderEmail, type RenderedEmail } from './renderEmail';

/**
 * The invite emails. Each takes only what the email may carry: the link and, where there is one, its expiry. No child, medical or
 * guardian detail is an input, so none can reach the page.
 */

/** Project invite (issue #475): sent when someone is invited to a project in a camp. */
export function projectInviteEmail(input: { acceptUrl: string; expiresAt: Date }): RenderedEmail {
  return renderEmail({
    subject: 'You have been invited to a project in Buxa',
    header: 'Buxa',
    paragraphs: [
      'You have been invited to a project in a Buxa camp.',
      'Open this link to sign in and see the project.',
      `The link works once and expires on ${input.expiresAt.toUTCString()}.`,
    ],
    button: { label: 'Open the project', url: input.acceptUrl },
    footer:
      'You received this because someone at a Buxa camp invited this email address. If you did not expect it, you can ignore it.',
  });
}
