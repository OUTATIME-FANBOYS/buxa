import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ConflictReport, type ConflictItem } from '../ConflictReport';

const item: ConflictItem = {
  key: 'pool-1',
  name: 'Canoes',
  from: '3 Dec, 09:00',
  to: '3 Dec, 11:00',
  detail: 'Needs 13 of 12 units',
  bookings: ['Rosa Delgado, 10 units', 'Sam Ito, 3 units'],
};

describe('ConflictReport', () => {
  it('groups the clashes by resource and by staff member', () => {
    const html = renderToStaticMarkup(
      <ConflictReport
        byResource={[item]}
        byStaff={[{ ...item, key: 'staff-1', name: 'Rosa Delgado', detail: '2 bookings overlap' }]}
        rangeLabel="from 3 Dec to 4 Dec"
      />,
    );

    expect(html).toContain('By resource');
    expect(html).toContain('By staff member');
    expect(html).toContain('Needs 13 of 12 units');
    expect(html).toContain('Rosa Delgado, 10 units; Sam Ito, 3 units');
  });

  it('says there are no clashes in a range that has none', () => {
    const html = renderToStaticMarkup(<ConflictReport byResource={[]} byStaff={[]} rangeLabel="from 3 Dec to 4 Dec" />);

    expect(html).toContain('No clashes');
    expect(html).toContain('Nothing clashes from 3 Dec to 4 Dec.');
  });

  it('keeps an empty group visible, so a screen reader hears it has none', () => {
    const html = renderToStaticMarkup(<ConflictReport byResource={[item]} byStaff={[]} rangeLabel="today" />);

    expect(html).toContain('No clashes in this group.');
  });
});
