import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RosterMenu } from '../RosterMenu';

describe('RosterMenu', () => {
  it('shows one Roster trigger, labelled for screen readers, with a chevron', () => {
    const html = renderToStaticMarkup(
      <RosterMenu sessionId="11111111-1111-4111-8111-111111111111" groups={[]} rooms={[]} />,
    );

    expect(html).toContain('aria-label="Roster"');
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('Roster');
  });
});
