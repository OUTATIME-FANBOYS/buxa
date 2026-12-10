import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { EnrolmentTable } from '@/components/components/classes/EnrolmentTable';
import { buildPanelRows } from '@/components/components/classes/enrolmentRows';

vi.mock('@/actions/classes', () => ({ cancelEnrolmentAction: vi.fn() }));

const rows = buildPanelRows(
  [
    {
      id: 'e1',
      classId: 'c1',
      className: 'Swim',
      camperId: 'cp1',
      camperName: 'Ada Lovelace',
      status: 'enrolled',
      enrolledAt: '2027-07-01T10:00:00.000Z',
    } as never,
    {
      id: 'e2',
      classId: 'c1',
      className: 'Swim',
      camperId: 'cp2',
      camperName: 'Grace Hopper',
      status: 'waitlisted',
      enrolledAt: '2027-07-02T10:00:00.000Z',
    } as never,
  ],
  [{ id: 'h1', householdName: 'Lovelace household', expiresAt: '2027-07-10T09:15:00.000Z' }],
);

const render = (canManage: boolean, list = rows, emptyLabel = 'Nobody is enrolled yet.') =>
  renderToStaticMarkup(
    <EnrolmentTable
      classId="c1"
      rows={list}
      canManage={canManage}
      timeZone="UTC"
      clockFormat="24h"
      emptyLabel={emptyLabel}
    />,
  );

describe('EnrolmentTable', () => {
  it('lists each camper with a status tag, and no contact details', () => {
    const html = render(false);
    expect(html).toContain('Ada Lovelace');
    expect(html).toContain('Enrolled');
    expect(html).toContain('#1 Waitlisted');
    expect(html).toContain('Lovelace household');
    expect(html).toContain('Held · until');
    expect(html).not.toMatch(/@|phone|email/i);
  });

  it('offers withdraw to staff on enrolled and waitlisted campers only, never on a held place', () => {
    const html = render(true);
    expect(html).toContain('aria-label="Withdraw Ada Lovelace"');
    expect(html).toContain('aria-label="Withdraw Grace Hopper"');
    expect(html).not.toContain('aria-label="Withdraw Lovelace household"');
  });

  it('has no withdraw controls for a viewer', () => {
    expect(render(false)).not.toContain('Withdraw');
  });

  it('says why the list is empty, in one row', () => {
    const html = render(false, [], 'No campers on the waitlist.');
    expect(html).toContain('No campers on the waitlist.');
  });
});
