import { describe, expect, it } from 'vitest';
import {
  appliedChips,
  applyChoice,
  applyRange,
  clearKind,
  filterHref,
  type FilterKind,
  type FilterValues,
} from '../filterState';

const kinds: FilterKind[] = [
  {
    type: 'choice',
    param: 'sessionId',
    label: 'Session',
    options: () => [
      { value: 's-1', label: 'Summer 1' },
      { value: 's-2', label: 'Summer 2' },
    ],
  },
  {
    type: 'choice',
    param: 'personId',
    label: 'Person',
    options: () => [{ value: 'p-1', label: 'Ada Lee' }],
  },
  { type: 'range', label: 'Date range', fromParam: 'from', toParam: 'to' },
];

const blank: FilterValues = { sessionId: '', personId: '', from: '', to: '' };

describe('filterHref', () => {
  it('writes only the applied parameters, in the kinds order, under the list path', () => {
    const values = { ...blank, to: '2027-07-03', personId: 'p-1', sessionId: 's-2' };

    expect(filterHref('/camp/attendance', kinds, values)).toBe(
      '/camp/attendance?sessionId=s-2&personId=p-1&to=2027-07-03',
    );
  });

  it('is the bare path when nothing is applied', () => {
    expect(filterHref('/camp/attendance', kinds, blank)).toBe('/camp/attendance');
  });
});

describe('restoring from the address', () => {
  it('reads the same parameters back into chips, so a refresh or back shows the same filters', () => {
    const fromUrl = Object.fromEntries(new URLSearchParams('?personId=p-1&from=2027-07-01&to=2027-07-03'));
    const values = { ...blank, ...fromUrl };
    const chips = appliedChips(kinds, values);

    expect(chips.map(chip => [chip.label, chip.value])).toEqual([
      ['Person', 'Ada Lee'],
      ['Date range', '2027-07-01 to 2027-07-03'],
    ]);
    expect(filterHref('/camp/attendance', kinds, values)).toBe(
      '/camp/attendance?personId=p-1&from=2027-07-01&to=2027-07-03',
    );
  });
});

describe('removing a chip', () => {
  it('returns the values without that filter, and the address follows', () => {
    const values = { ...blank, personId: 'p-1', sessionId: 's-1' };
    const [sessionChip] = appliedChips(kinds, values);

    expect(sessionChip?.label).toBe('Session');
    expect(filterHref('/camp/attendance', kinds, sessionChip?.remove ?? values)).toBe('/camp/attendance?personId=p-1');
  });

  it('removes both ends of a date range in one chip', () => {
    const values = { ...blank, from: '2027-07-01', to: '2027-07-03' };
    const [range] = appliedChips(kinds, values);

    expect(range?.remove.from).toBe('');
    expect(range?.remove.to).toBe('');
  });
});

describe('"All" clears a kind', () => {
  it('applying the empty choice clears only that parameter', () => {
    const kind = kinds[0];
    if (kind?.type !== 'choice') {
      throw new Error('the session kind is a choice');
    }
    const next = applyChoice(kind, { ...blank, sessionId: 's-1', personId: 'p-1' }, '');

    expect(next.sessionId).toBe('');
    expect(next.personId).toBe('p-1');
  });

  it('clearing a range empties both ends; setting it fills both', () => {
    const range = kinds[2];
    if (range?.type !== 'range') {
      throw new Error('the date kind is a range');
    }
    expect(clearKind(range, { ...blank, from: '2027-07-01', to: '2027-07-02' })).toMatchObject({ from: '', to: '' });
    expect(applyRange(range, blank, '2027-07-01', '2027-07-02')).toMatchObject({
      from: '2027-07-01',
      to: '2027-07-02',
    });
  });
});

describe('adding a filter', () => {
  it('a choice replaces the value already applied for that kind', () => {
    const kind = kinds[1];
    if (kind?.type !== 'choice') {
      throw new Error('the person kind is a choice');
    }
    expect(applyChoice(kind, { ...blank, personId: 'p-1' }, 'p-2').personId).toBe('p-2');
  });
});
