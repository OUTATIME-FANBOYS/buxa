import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ClashPreview } from '../ClashPreview';

const clash = {
  remaining: 2,
  overCapacity: true,
  clashing: [
    { id: 'b', poolId: 'p', quantity: 10, startsAt: '', endsAt: '', label: 'Rosa Delgado, 10 units, 09:00 to 13:00' },
  ],
};

describe('ClashPreview', () => {
  it('asks for the missing details while nothing is chosen', () => {
    const html = renderToStaticMarkup(<ClashPreview check={null} units={12} quantity={1} poolName={null} />);

    expect(html).toContain('Choose a resource, a start, an end and a number of units');
  });

  it('shows the units still free when the time fits', () => {
    const html = renderToStaticMarkup(
      <ClashPreview
        check={{ remaining: 8, overCapacity: false, clashing: [] }}
        units={12}
        quantity={3}
        poolName="Canoes"
      />,
    );

    expect(html).toContain('8 of 12 units free in Canoes for this time.');
    expect(html).not.toContain('Not enough units');
  });

  it('names the booking that clashes and says the server checks again on save', () => {
    const html = renderToStaticMarkup(<ClashPreview check={clash} units={12} quantity={3} poolName="Canoes" />);

    expect(html).toContain('Not enough units. 2 free, and this booking needs 3.');
    expect(html).toContain('Rosa Delgado, 10 units, 09:00 to 13:00');
    expect(html).toContain('The server checks again when you save.');
  });

  it('announces the preview politely as it changes', () => {
    const html = renderToStaticMarkup(
      <ClashPreview
        check={{ remaining: 8, overCapacity: false, clashing: [] }}
        units={12}
        quantity={3}
        poolName={null}
      />,
    );

    expect(html).toContain('role="status"');
  });
});
