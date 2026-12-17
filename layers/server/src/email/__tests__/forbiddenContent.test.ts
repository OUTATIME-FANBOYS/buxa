import { describe, expect, it } from 'vitest';
import { projectInviteEmail } from '../inviteTemplates';

/** Words and details that must never appear in an email: child names, medical notes, guardian and contact details. */
const FORBIDDEN = [
  'Jordan',
  'Lee',
  'child',
  'camper',
  'allerg',
  'medical',
  'medication',
  'diagnos',
  'doctor',
  'guardian',
  'parent',
  'date of birth',
  'date_of_birth',
  'birthday',
  'phone',
  '0400',
  '1990-',
];

describe('email content', () => {
  const email = projectInviteEmail({
    acceptUrl: 'https://buxa.example.test/invites/accept?token=abc123',
    expiresAt: new Date('2026-12-23T10:00:00.000Z'),
  });

  it.each(FORBIDDEN)('never contains %s in the HTML or the text part', term => {
    expect(email.html.toLowerCase()).not.toContain(term.toLowerCase());
    expect(email.text.toLowerCase()).not.toContain(term.toLowerCase());
    expect(email.subject.toLowerCase()).not.toContain(term.toLowerCase());
  });

  it('names no person and carries only the link and the expiry', () => {
    const urls = email.text.match(/https?:\/\/\S+/g) ?? [];
    expect(urls).toEqual(['https://buxa.example.test/invites/accept?token=abc123']);
    expect(email.text).toContain('expires on');
  });
});
