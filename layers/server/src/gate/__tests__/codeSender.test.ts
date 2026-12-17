import { describe, expect, it } from 'vitest';
import { createCodeSender, type CodeMessage } from '../codeSender';
import {
  createResendInviteEmailSender,
  devOutboxInviteEmailSender,
  selectInviteEmailSender,
} from '../../invites/email/InviteEmailSender';
import { createLogger, type Logger } from '../../shared/log';

const KEY = 're_test_key_do_not_leak';
const CODE = '482913';
const MESSAGE: CodeMessage = {
  to: 'family@example.test',
  code: CODE,
  campName: 'Riverside Camp',
  purpose: 'gate',
  expiresInMinutes: 15,
};

/** A logger that keeps every line it is given, so a test can check that the key and the address never reach a log. */
function recordingLog(): { log: Logger; lines: string[] } {
  const lines: string[] = [];
  const log = createLogger('trace', line => {
    lines.push(line);
  });

  return { log, lines };
}

function fakeFetch(status: number, calls: { url: string; body: string }[]): typeof fetch {
  return ((url: string, init?: RequestInit) => {
    calls.push({ url, body: typeof init?.body === 'string' ? init.body : '' });

    return Promise.resolve(new Response(`bad key ${KEY}`, { status }));
  }) as typeof fetch;
}

describe('check-in code sender', () => {
  it('in development, sends nothing through the network', async () => {
    const calls: unknown[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (...args: unknown[]) => {
      calls.push(args);

      return Promise.resolve(new Response('{}', { status: 200 }));
    };
    try {
      const { log } = recordingLog();
      const sender = createCodeSender({ environment: 'development', log, transport: devOutboxInviteEmailSender });
      await sender.send(MESSAGE);
    } finally {
      globalThis.fetch = original;
    }

    expect(calls).toEqual([]);
  });

  it('in production with the Resend transport, sends the code email with the code, the camp and the expiry only', async () => {
    const calls: { url: string; body: string }[] = [];
    const transport = createResendInviteEmailSender(
      { apiKey: KEY, domain: 'camp.example.test' },
      fakeFetch(200, calls),
    );
    const { log } = recordingLog();
    const sender = createCodeSender({ environment: 'production', log, transport });

    await sender.send(MESSAGE);

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.resend.com/emails');
    const body = JSON.parse(calls[0].body) as { to: string[]; subject: string; text: string; html: string };
    expect(body.to).toEqual(['family@example.test']);
    expect(body.subject).toBe('Your check-in code for Riverside Camp');
    expect(body.text).toContain(CODE);
    expect(body.html).toContain(CODE);
    expect(body.text).toContain('15 minutes');
    expect(body.text).not.toMatch(/https?:\/\//);
  });

  it('a Resend failure rejects with the status only, and the key is in neither the error nor the log', async () => {
    const calls: { url: string; body: string }[] = [];
    const transport = createResendInviteEmailSender(
      { apiKey: KEY, domain: 'camp.example.test' },
      fakeFetch(401, calls),
    );
    const { log, lines } = recordingLog();
    const sender = createCodeSender({ environment: 'production', log, transport });

    let failure: Error | undefined;
    try {
      await sender.send(MESSAGE);
    } catch (error) {
      failure = error as Error;
    }

    expect(failure?.message).toBe('Email was not sent (Resend answered 401).');
    expect(failure?.message).not.toContain(KEY);
    expect(lines.join('\n')).not.toContain(KEY);
    expect(lines.join('\n')).not.toContain('family@example.test');
    expect(lines.join('\n')).toContain('check-in code not sent');
  });

  it('a production deployment with no key sends nothing', async () => {
    const original = globalThis.fetch;
    const calls: unknown[] = [];
    globalThis.fetch = (...args: unknown[]) => {
      calls.push(args);

      return Promise.resolve(new Response('{}', { status: 200 }));
    };
    try {
      const { log } = recordingLog();
      const transport = selectInviteEmailSender({ NODE_ENV: 'production' });
      const sender = createCodeSender({ environment: 'production', log, transport });

      await sender.send(MESSAGE);
    } finally {
      globalThis.fetch = original;
    }

    expect(calls).toEqual([]);
  });
});
