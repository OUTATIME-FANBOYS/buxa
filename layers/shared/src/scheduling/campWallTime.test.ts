import { describe, expect, it } from 'vitest';
import { addCalendarDays, instantToWallTime, wallTimeToInstant } from './campWallTime';

const SYDNEY = 'Australia/Sydney';

describe('wallTimeToInstant: camp wall-clock times become instants in the camp zone', () => {
  it('reads an ordinary time in the camp zone', () => {
    // 09:00 on 3 Dec 2026 is AEDT (UTC+11), so 22:00 UTC on 2 Dec.
    expect(wallTimeToInstant('2026-12-03T09:00', SYDNEY)).toBe('2026-12-02T22:00:00.000Z');
  });

  it('refuses a time a clock change skips (Sydney springs forward on 4 Oct 2026 at 02:00)', () => {
    expect(wallTimeToInstant('2026-10-04T02:30', SYDNEY)).toBeNull();
  });

  it('reads a repeated time (clocks going back) as its first occurrence', () => {
    // Sydney falls back on 5 Apr 2026: 02:30 happens at AEDT (UTC+11) first, then at AEST.
    expect(wallTimeToInstant('2026-04-05T02:30', SYDNEY)).toBe('2026-04-04T15:30:00.000Z');
  });

  it('returns null for text that is not a date and time', () => {
    expect(wallTimeToInstant('', SYDNEY)).toBeNull();
    expect(wallTimeToInstant('2026-12-03 09:00', SYDNEY)).toBeNull();
    expect(wallTimeToInstant('2026-13-03T09:00', SYDNEY)).toBeNull();
  });

  it('round-trips through instantToWallTime outside a clock change', () => {
    const instant = wallTimeToInstant('2027-07-05T14:45', SYDNEY);
    expect(instant).not.toBeNull();
    expect(instantToWallTime(instant ?? '', SYDNEY)).toBe('2027-07-05T14:45');
  });
});

describe('addCalendarDays', () => {
  it('steps across month and year ends without a zone', () => {
    expect(addCalendarDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addCalendarDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addCalendarDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});
