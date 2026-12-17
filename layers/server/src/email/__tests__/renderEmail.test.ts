import { describe, expect, it } from 'vitest';
import { renderEmail, type EmailTemplate } from '../renderEmail';
import { projectInviteEmail } from '../inviteTemplates';

const base: EmailTemplate = {
  subject: 'Your code',
  header: 'Buxa',
  paragraphs: ['First paragraph.', 'Second paragraph.'],
  footer: 'You received this because you asked for it.',
};

describe('rendering one email', () => {
  it('renders an HTML part and a plain-text part from the same template', () => {
    const email = renderEmail({
      ...base,
      button: { label: 'Open', url: 'https://camp.example.test/x?a=1&b=2' },
      code: { label: 'Your code', value: '482913' },
    });

    expect(email.subject).toBe('Your code');
    expect(email.html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(email.html).toContain('First paragraph.');
    expect(email.html).toContain('482913');
    expect(email.html).toContain('href="https://camp.example.test/x?a=1&amp;b=2"');
    expect(email.text).toBe(
      [
        'Buxa',
        '',
        'First paragraph.',
        '',
        'Second paragraph.',
        '',
        'Your code: 482913',
        '',
        'Open: https://camp.example.test/x?a=1&b=2',
        '',
        'You received this because you asked for it.',
      ].join('\n'),
    );
  });

  it('uses inline styles only, with no stylesheet or script', () => {
    const { html } = renderEmail(base);

    expect(html).not.toMatch(/<style/i);
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/<link/i);
    expect(html).toMatch(/style="/);
  });

  it('escapes text that comes from outside the template', () => {
    const { html, text } = renderEmail({
      ...base,
      header: '<b>Camp</b>',
      paragraphs: ['Tom & "Jerry" <script>x</script>'],
    });

    expect(html).toContain('&lt;b&gt;Camp&lt;/b&gt;');
    expect(html).toContain('Tom &amp; &quot;Jerry&quot; &lt;script&gt;x&lt;/script&gt;');
    expect(html).not.toContain('<script>x');
    expect(text).toContain('Tom & "Jerry" <script>x</script>');
  });

  it('refuses a subject or header that spans lines', () => {
    expect(() => renderEmail({ ...base, subject: 'Hi\r\nBcc: someone@example.test' })).toThrow(/one line/);
    expect(() => renderEmail({ ...base, header: 'Line\nTwo' })).toThrow(/one line/);
  });

  it('refuses a footer that is empty, because every email must say why it was sent', () => {
    expect(() => renderEmail({ ...base, footer: '   ' })).toThrow(/footer/);
  });

  it('refuses a button link that is not http or https', () => {
    expect(() => renderEmail({ ...base, button: { label: 'Open', url: 'javascript:alert(1)' } })).toThrow(/http/);
  });
});

describe('the project invite email', () => {
  const expiresAt = new Date('2026-12-23T10:00:00.000Z');
  const acceptUrl = 'https://buxa.example.test/invites/accept?token=abc123';

  it('keeps the subject and the link and expiry lines of the text part', () => {
    const email = projectInviteEmail({ acceptUrl, expiresAt });

    expect(email.subject).toBe('You have been invited to a project in Buxa');
    expect(email.text).toContain(acceptUrl);
    expect(email.text).toContain(`The link works once and expires on ${expiresAt.toUTCString()}.`);
    expect(email.text).toContain('You have been invited to a project in a Buxa camp.');
  });

  it('renders the button with the same link in the HTML part', () => {
    const email = projectInviteEmail({ acceptUrl, expiresAt });

    expect(email.html).toContain(`href="${acceptUrl}"`);
    expect(email.html).toContain('Open the project');
  });
});
