import type { EmailSendResult, InviteEmail, InviteEmailSender } from './InviteEmailSender';

/** Test double: keeps every email it is asked to send, and can be told to fail. Sends nothing. */
export class RecordingInviteEmailSender implements InviteEmailSender {
  readonly sent: InviteEmail[] = [];
  failNext = false;

  send(email: InviteEmail): Promise<EmailSendResult> {
    if (this.failNext) {
      this.failNext = false;

      return Promise.reject(new Error('Invite email was not sent (test double).'));
    }
    this.sent.push(email);

    return Promise.resolve({ providerMessageId: null });
  }
}
