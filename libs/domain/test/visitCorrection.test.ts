import { describe, expect, it } from 'vitest';
import { CORRECTION_REASON_MAX, decideVisitCorrection } from '../src';

const NOW = new Date('2027-07-10T12:00:00.000Z');
const base = {
  checkedInAt: '2027-07-10T09:00:00.000Z',
  checkedOutAt: '2027-07-10T11:30:00.000Z',
  reason: 'Badge scanned late',
  now: NOW,
};

describe('decideVisitCorrection', () => {
  it('allows valid times and a reason, and returns the trimmed reason', () => {
    expect(decideVisitCorrection({ ...base, reason: '  Badge scanned late  ' })).toEqual({
      kind: 'allow',
      reason: 'Badge scanned late',
    });
  });

  it('refuses a blank reason, and one made of spaces only', () => {
    expect(decideVisitCorrection({ ...base, reason: '' })).toEqual({ kind: 'refuse', reason: 'reason_required' });
    expect(decideVisitCorrection({ ...base, reason: '   ' })).toEqual({ kind: 'refuse', reason: 'reason_required' });
  });

  it('allows a reason of exactly 500 characters and refuses 501', () => {
    expect(decideVisitCorrection({ ...base, reason: 'x'.repeat(CORRECTION_REASON_MAX) }).kind).toBe('allow');
    expect(decideVisitCorrection({ ...base, reason: 'x'.repeat(CORRECTION_REASON_MAX + 1) })).toEqual({
      kind: 'refuse',
      reason: 'reason_too_long',
    });
  });

  it('refuses check-out before check-in, and check-out equal to check-in', () => {
    expect(
      decideVisitCorrection({
        ...base,
        checkedInAt: '2027-07-10T11:00:00.000Z',
        checkedOutAt: '2027-07-10T10:00:00.000Z',
      }),
    ).toEqual({ kind: 'refuse', reason: 'check_out_before_check_in' });
    expect(
      decideVisitCorrection({
        ...base,
        checkedInAt: '2027-07-10T10:00:00.000Z',
        checkedOutAt: '2027-07-10T10:00:00.000Z',
      }),
    ).toEqual({ kind: 'refuse', reason: 'check_out_before_check_in' });
  });

  it('refuses a time that is not a date', () => {
    expect(decideVisitCorrection({ ...base, checkedInAt: 'not a time' })).toEqual({
      kind: 'refuse',
      reason: 'invalid_time',
    });
  });

  it('refuses a time more than the grace period ahead of now, and allows one within it', () => {
    expect(decideVisitCorrection({ ...base, checkedOutAt: '2027-07-10T12:10:00.000Z' })).toEqual({
      kind: 'refuse',
      reason: 'in_future',
    });
    expect(decideVisitCorrection({ ...base, checkedOutAt: '2027-07-10T12:04:00.000Z' }).kind).toBe('allow');
  });
});
