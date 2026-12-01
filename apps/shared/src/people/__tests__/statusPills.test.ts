import { describe, expect, it } from 'vitest';
import { ACCESS_LABEL, ACCESS_TONE, ON_SITE_DISPLAY } from '../status';
import { STATUS_DISPLAY } from '../../attendance/status';
import { classState } from '../../classes/classState';

// Pins the words and colour each status shows today. Two membership maps exist on purpose: the attendance
// screens (STATUS_DISPLAY) and the people screens (ACCESS_LABEL, ACCESS_TONE) word some statuses differently.

describe('membership status words and tones (people screens)', () => {
  it('pins the label and tone for every status', () => {
    expect(
      (['valid', 'not_started', 'expired', 'revoked', 'none'] as const).map(s => [s, ACCESS_LABEL[s], ACCESS_TONE[s]]),
    ).toEqual([
      ['valid', 'Valid', 'ok'],
      ['not_started', 'Not started', 'brand'],
      ['expired', 'Expired', 'warn'],
      ['revoked', 'Revoked', 'crit'],
      ['none', 'No membership', 'neutral'],
    ]);
  });
});

describe('membership status words and tones (attendance screens)', () => {
  it('pins the label and tone for every status', () => {
    expect(
      (['valid', 'not_started', 'expired', 'revoked', 'none'] as const).map(s => [
        s,
        STATUS_DISPLAY[s].label,
        STATUS_DISPLAY[s].tone,
      ]),
    ).toEqual([
      ['valid', 'Valid', 'ok'],
      ['not_started', 'Not started yet', 'brand'],
      ['expired', 'Expired', 'crit'],
      ['revoked', 'Revoked', 'neutral'],
      ['none', 'No membership', 'neutral'],
    ]);
  });
});

describe('on-site marker', () => {
  it('pins the label and tone', () => {
    expect(ON_SITE_DISPLAY).toEqual({ label: 'On site', tone: 'brand' });
  });
});

describe('class seat state', () => {
  it('pins the label and tone for each seat state', () => {
    expect(classState({ capacity: 12, seatsTaken: 3, waitlisted: 0 })).toEqual({
      label: '9 left',
      tone: 'ok',
      full: false,
    });
    expect(classState({ capacity: 3, seatsTaken: 3, waitlisted: 0 })).toEqual({
      label: 'Full',
      tone: 'warn',
      full: true,
    });
    expect(classState({ capacity: 3, seatsTaken: 3, waitlisted: 2 })).toEqual({
      label: 'Full, with a waitlist',
      tone: 'warn',
      full: true,
    });
  });
});
