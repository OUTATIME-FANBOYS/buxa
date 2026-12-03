import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AttendanceEntry } from '@buxa/contracts';
import { LogTable } from '@/components/components/attendance';

const closed = {
  id: 'v-closed',
  personName: 'Mia Cole',
  checkedInAt: '2027-07-03T09:00:00.000Z',
  checkedOutAt: '2027-07-03T11:30:00.000Z',
  checkedInByName: 'Rosa',
  checkedOutByName: 'Tom',
  collectedByName: null,
  method: 'qr',
  overrideReason: null,
  note: null,
  sessionName: 'Summer 1',
  className: 'Swim Juniors',
} as unknown as AttendanceEntry;

const open = { ...closed, id: 'v-open', checkedOutAt: null, checkedOutByName: null } as unknown as AttendanceEntry;

const LONDON = { timeZone: 'Europe/London', clockFormat: '24h' } as const;

describe('LogTable "Correct times"', () => {
  it('shows the action on a closed visit when the viewer may correct (attendance:override)', () => {
    const html = renderToStaticMarkup(<LogTable entries={[closed]} {...LONDON} canCorrect />);
    expect(html).toContain('Correct times');
    expect(html).toContain('aria-label="Correct times for Mia Cole"');
    expect(html).toContain('<td data-label="Correct">');
  });

  it('shows a dash, not the action, on a visit that is still open', () => {
    const html = renderToStaticMarkup(<LogTable entries={[open]} {...LONDON} canCorrect />);
    expect(html).not.toContain('Correct times');
    expect(html).toContain('<td data-label="Correct"><span class="muted">—</span></td>');
  });

  it('shows no action and no column for staff (canCorrect left out)', () => {
    const html = renderToStaticMarkup(<LogTable entries={[closed, open]} {...LONDON} />);
    expect(html).not.toContain('Correct times');
    expect(html).not.toContain('data-label="Correct"');
  });
});
