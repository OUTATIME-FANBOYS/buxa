import { settle } from '@buxa/domain';
import { checkInCodeEmail } from '../email/checkInCodeTemplate';
import { devOutboxInviteEmailSender, type InviteEmailSender } from '../invites/email/InviteEmailSender';
import type { Logger } from '../shared/log';

/** A code message. Its text is the same whether it is sent or shown in development. */
export interface CodeMessage {
  to: string;
  code: string;
  campName: string;
  purpose: 'gate' | 'desk';
  expiresInMinutes: number;
}

/** Where a check-in code goes. */
export interface CodeSender {
  send(message: CodeMessage): Promise<void>;
}

/**
 * Sends the check-in code through the shared email module: the code template (layers/server/src/email) and the transport the invite
 * emails use. The transport is the Resend sender when RESEND_API_KEY is set outside development and tests, and the dev outbox (which
 * sends nothing) everywhere else. A failed send rethrows with the transport's message, which carries the HTTP status only.
 * It never logs the address, and it logs the code only in development, where the code is the only way to check in.
 */
export function createCodeSender(options: {
  environment: 'development' | 'test' | 'production';
  log: Logger;
  transport?: InviteEmailSender;
}): CodeSender {
  const transport = options.transport ?? devOutboxInviteEmailSender;

  return {
    send: async message => {
      const email = checkInCodeEmail(message);
      if (options.environment === 'development') {
        options.log.warn({ subject: email.subject, text: email.text }, 'development only: check-in code not emailed');
      }
      try {
        await transport.send({ to: message.to, subject: email.subject, text: email.text, html: email.html });
      } catch (error) {
        options.log.error({ purpose: message.purpose }, 'check-in code not sent');
        throw error;
      }
    },
  };
}

/** Keeps every message in memory, for tests. */
export function createMemoryCodeSender(): CodeSender & { readonly sent: CodeMessage[] } {
  const sent: CodeMessage[] = [];

  return {
    sent,
    send: message =>
      settle(() => {
        sent.push(message);
      }),
  };
}
