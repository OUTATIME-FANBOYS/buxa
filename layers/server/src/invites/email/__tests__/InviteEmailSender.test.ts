import { describe, expect, it } from 'vitest';
import {
  createResendInviteEmailSender,
  devOutboxInviteEmailSender,
  inviteFromAddress,
  selectInviteEmailSender,
} from '../InviteEmailSender';

const KEY = 're_test_key_not_real_0123456789';

describe('choosing the invite email sender', () => {
  it('uses the dev outbox when no key is set', () => {
    expect(selectInviteEmailSender({ RESEND_EMAIL_DOMAIN: 'camp.example.test' })).toBe(devOutboxInviteEmailSender);
  });

  it('uses the dev outbox under tests and in development, even with a key', () => {
    expect(selectInviteEmailSender({ RESEND_API_KEY: KEY, RESEND_EMAIL_DOMAIN: 'x.test', NODE_ENV: 'test' })).toBe(
      devOutboxInviteEmailSender,
    );
    expect(selectInviteEmailSender({ RESEND_API_KEY: KEY, RESEND_EMAIL_DOMAIN: 'x.test', VITEST: 'true' })).toBe(
      devOutboxInviteEmailSender,
    );
    expect(
      selectInviteEmailSender({ RESEND_API_KEY: KEY, RESEND_EMAIL_DOMAIN: 'x.test', NODE_ENV: 'development' }),
    ).toBe(devOutboxInviteEmailSender);
  });

  it('uses the Resend sender when the key is set outside tests and development', () => {
    expect(
      selectInviteEmailSender({ RESEND_API_KEY: KEY, RESEND_EMAIL_DOMAIN: 'x.test', NODE_ENV: 'production' }),
    ).not.toBe(devOutboxInviteEmailSender);
  });

  it('refuses to start the Resend sender without a sending domain', () => {
    expect(() => selectInviteEmailSender({ RESEND_API_KEY: KEY, NODE_ENV: 'production' })).toThrow(
      /RESEND_EMAIL_DOMAIN/,
    );
  });
});

describe('the Resend sender', () => {
  it('sends from invites@ on the configured domain, with the key as a bearer token', async () => {
    const urls: string[] = [];
    const auth: string[] = [];
    const bodies: string[] = [];
    const fakeFetch = ((url: string, init?: RequestInit) => {
      urls.push(url);
      auth.push(String((init?.headers as Record<string, string>).Authorization));
      bodies.push(typeof init?.body === 'string' ? init.body : '');

      return Promise.resolve(new Response('{}', { status: 200 }));
    }) as typeof fetch;
    const sender = createResendInviteEmailSender({ apiKey: KEY, domain: 'camp.example.test' }, fakeFetch);

    await sender.send({
      to: 'jordan.lee@example.test',
      subject: 'Invite',
      text: 'Open the link.',
      html: '<p>Open the link.</p>',
    });

    expect(urls).toEqual(['https://api.resend.com/emails']);
    expect(auth).toEqual([`Bearer ${KEY}`]);
    const body = JSON.parse(bodies[0]) as { from: string; to: string[] };
    expect(body.from).toBe('invites@camp.example.test');
    expect(body.to).toEqual(['jordan.lee@example.test']);
  });

  it('returns the provider message id from Resend, and null when the answer has none', async () => {
    const withId = createResendInviteEmailSender({ apiKey: KEY, domain: 'camp.example.test' }, () =>
      Promise.resolve(new Response('{"id":"msg_123"}', { status: 200 })),
    );
    const withoutId = createResendInviteEmailSender({ apiKey: KEY, domain: 'camp.example.test' }, () =>
      Promise.resolve(new Response('not json', { status: 200 })),
    );
    const email = { to: 'a@example.test', subject: 's', text: 't', html: '<p>t</p>' };

    expect(await withId.send(email)).toEqual({ providerMessageId: 'msg_123' });
    expect(await withoutId.send(email)).toEqual({ providerMessageId: null });
  });

  it('reports a failed send by status only: no key, no response body', async () => {
    const fakeFetch = (() => Promise.resolve(new Response(`bad key ${KEY}`, { status: 401 }))) as typeof fetch;
    const sender = createResendInviteEmailSender({ apiKey: KEY, domain: 'camp.example.test' }, fakeFetch);

    let failure: Error | undefined;
    try {
      await sender.send({ to: 'a@example.test', subject: 's', text: 't', html: '<p>t</p>' });
    } catch (error) {
      failure = error as Error;
    }

    expect(failure?.message).toBe('Invite email was not sent (Resend answered 401).');
    expect(failure?.message).not.toContain(KEY);
  });

  it('sends the HTML and the text part together', async () => {
    const bodies: string[] = [];
    const fakeFetch = ((_url: string, init?: RequestInit) => {
      bodies.push(typeof init?.body === 'string' ? init.body : '');

      return Promise.resolve(new Response('{}', { status: 200 }));
    }) as typeof fetch;
    const sender = createResendInviteEmailSender({ apiKey: KEY, domain: 'camp.example.test' }, fakeFetch);

    await sender.send({ to: 'a@example.test', subject: 's', text: 'plain', html: '<p>rich</p>' });

    const body = JSON.parse(bodies[0]) as { text: string; html: string };
    expect(body.text).toBe('plain');
    expect(body.html).toBe('<p>rich</p>');
  });

  it('the dev outbox sender sends nothing: no fetch call', async () => {
    const calls: unknown[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (...args: unknown[]) => {
      calls.push(args);

      return Promise.resolve(new Response('{}', { status: 200 }));
    };
    try {
      await devOutboxInviteEmailSender.send({ to: 'a@example.test', subject: 's', text: 't', html: '<p>h</p>' });
    } finally {
      globalThis.fetch = original;
    }

    expect(calls).toEqual([]);
  });

  it('builds the sender address from the domain', () => {
    expect(inviteFromAddress(' camp.example.test ')).toBe('invites@camp.example.test');
  });
});
