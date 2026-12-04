import { describe, expect, it } from 'vitest';
import { dayRange, dayRangeInstants, MAX_RANGE_DAYS } from '../bookingRange';

const TODAY = '2026-12-03';

describe('dayRange', () => {
  it('defaults to today and the six days after', () => {
    expect(dayRange({}, TODAY)).toEqual({ from: '2026-12-03', to: '2026-12-09' });
  });

  it('keeps a valid range from the address', () => {
    expect(dayRange({ from: '2026-12-10', to: '2026-12-12' }, TODAY)).toEqual({ from: '2026-12-10', to: '2026-12-12' });
  });

  it('ignores a bad day and a range that ends before it starts', () => {
    expect(dayRange({ from: 'soon', to: '2026-12-01' }, TODAY)).toEqual({ from: '2026-12-03', to: '2026-12-09' });
    expect(dayRange({ from: '2026-12-10', to: '2026-12-01' }, TODAY)).toEqual({ from: '2026-12-10', to: '2026-12-16' });
  });

  it('cuts a range longer than the most days a page shows', () => {
    const { from, to } = dayRange({ from: '2026-12-01', to: '2027-12-01' }, TODAY);
    expect(from).toBe('2026-12-01');
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
    expect(days).toBe(MAX_RANGE_DAYS);
  });
});

describe('dayRangeInstants', () => {
  it('starts at the first camp midnight and ends at the midnight after the last day', () => {
    const instants = dayRangeInstants({ from: '2026-12-03', to: '2026-12-03' }, 'Australia/Sydney');

    expect(instants).toEqual({ from: '2026-12-02T13:00:00.000Z', to: '2026-12-03T13:00:00.000Z' });
  });
});
