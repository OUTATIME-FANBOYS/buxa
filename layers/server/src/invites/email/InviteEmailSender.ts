/**
 * Sending invite emails (issue #475). The service depends on the InviteEmailSender interface, so the sender can change without touching
 * the invite rules. Two senders exist:
 *   - the Resend sender, which calls the Resend HTTP API with fetch;
 *   - the dev outbox sender, which sends nothing (development and tests).
 *
 * Secrets: RESEND_API_KEY is read from process.env and never logged, echoed or put in an error message. A send that fails reports only
 * the HTTP status.
 *
 * Email bodies carry no child or medical details: only the camp name, the project name, the link and the expiry.
 */

export interface InviteEmail {
  to: string;
  subject: string;
  /** The plain-text part. */
  text: string;
  /** The HTML part, built from the shared email template (layers/server/src/email). */
  html: string;
}

/** What a sender reports back. The provider's message id (null when nothing was sent, as in the dev outbox). Message bodies are never returned. */
export interface EmailSendResult {
  providerMessageId: string | null;
}

export interface InviteEmailSender {
  send(email: InviteEmail): Promise<EmailSendResult>;
}

export interface InviteEmailEnv {
  RESEND_API_KEY?: string;
  RESEND_EMAIL_DOMAIN?: string;
  NODE_ENV?: string;
  VITEST?: string;
}

const RESEND_URL = 'https://api.resend.com/emails';

/** The sender address for invites: invites@ on the verified domain. */
export function inviteFromAddress(domain: string): string {
  return `invites@${domain.trim()}`;
}

/**
 * Sends through the Resend HTTP API. Throws on a non-2xx answer with the status only, so the key and the response body never reach
 * an error message or a log.
 */
export function createResendInviteEmailSender(
  config: { apiKey: string; domain: string },
  fetchImpl: typeof fetch = fetch,
): InviteEmailSender {
  return {
    async send(email) {
      const response = await fetchImpl(RESEND_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: inviteFromAddress(config.domain),
          to: [email.to],
          subject: email.subject,
          text: email.text,
          html: email.html,
        }),
      });
      if (!response.ok) {
        throw new Error(`Invite email was not sent (Resend answered ${response.status}).`);
      }

      return { providerMessageId: await readResendMessageId(response) };
    },
  };
}

/** Reads only the message id from Resend's answer. Anything else in the body is dropped, and a body that is not JSON gives null. */
async function readResendMessageId(response: Response): Promise<string | null> {
  try {
    const body = (await response.json()) as { id?: unknown };

    return typeof body.id === 'string' && body.id.length > 0 ? body.id : null;
  } catch {
    return null;
  }
}

/** Sends nothing. The invite row is still stored, so the staff list shows it. Used in development and in tests. */
export const devOutboxInviteEmailSender: InviteEmailSender = {
  async send() {
    // Deliberately empty: no real send outside production.
    return { providerMessageId: null };
  },
};

/**
 * The real sender is used only when RESEND_API_KEY is set and the app is not in development or under tests. Everywhere else the dev
 * outbox sender is used, so no invite email leaves a developer machine or a test run. RESEND_EMAIL_DOMAIN is required with the key.
 */
export function selectInviteEmailSender(env: InviteEmailEnv): InviteEmailSender {
  const apiKey = env.RESEND_API_KEY?.trim();
  const inTest = env.VITEST === 'true' || env.NODE_ENV === 'test';
  const inDevelopment = env.NODE_ENV === 'development';
  if (!apiKey || inTest || inDevelopment) {
    return devOutboxInviteEmailSender;
  }
  const domain = env.RESEND_EMAIL_DOMAIN?.trim();
  if (!domain) {
    throw new Error('RESEND_EMAIL_DOMAIN is not set, so invite emails cannot be sent.');
  }

  return createResendInviteEmailSender({ apiKey, domain });
}
