import { describe, expect, it } from 'vitest';
import { checkInCodeEmail } from '../checkInCodeTemplate';

/** Words and details that must never appear in the check-in code email: child names, medical notes, guardian and contact details. */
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

const CODE = '482913';

describe('check-in code email', () => {
  const gate = checkInCodeEmail({ campName: 'Riverside Camp', code: CODE, expiresInMinutes: 15, purpose: 'gate' });
  const desk = checkInCodeEmail({ campName: 'Riverside Camp', code: CODE, expiresInMinutes: 15, purpose: 'desk' });

  it('renders the subject, an HTML part and a text part with the camp name, the code and the expiry', () => {
    for (const email of [gate, desk]) {
      expect(email.subject).toBe('Your check-in code for Riverside Camp');
      expect(email.html).toContain('<!DOCTYPE html>');
      expect(email.html).toContain(CODE);
      expect(email.html).toContain('Riverside Camp');
      expect(email.text).toContain(`Your check-in code: ${CODE}`);
      expect(email.text).toContain('Riverside Camp');
      expect(email.text).toContain('15 minutes');
    }
  });

  it('words the reason for the desk and the gate', () => {
    expect(gate.text).toContain('You asked to check in at the gate.');
    expect(desk.text).toContain('A staff member at the desk asked for this code');
  });

  it.each(FORBIDDEN)('never contains %s in the subject, the HTML or the text part', term => {
    for (const email of [gate, desk]) {
      expect(email.subject.toLowerCase()).not.toContain(term.toLowerCase());
      expect(email.html.toLowerCase()).not.toContain(term.toLowerCase());
      expect(email.text.toLowerCase()).not.toContain(term.toLowerCase());
    }
  });

  it('carries no link and no button', () => {
    expect(gate.text).not.toMatch(/https?:\/\//);
    expect(gate.html).not.toContain('<a ');
  });

  it('rejects a camp name that would break the subject line', () => {
    expect(() =>
      checkInCodeEmail({ campName: 'Riverside\nCamp', code: CODE, expiresInMinutes: 15, purpose: 'gate' }),
    ).toThrow();
  });
});
