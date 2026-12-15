import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/actions/classes', () => ({ promoteWaitlistAction: vi.fn() }));

import { WaitlistBanner } from '@/components/components/classes/WaitlistBanner';

describe('WaitlistBanner', () => {
  it('names the free places and the camper first on the waitlist, as a status message', () => {
    const html = renderToStaticMarkup(<WaitlistBanner sessionId="s1" classId="c1" free={2} first="Theo Brandt" />);
    expect(html).toContain('role="status"');
    expect(html).toContain('2 places are free.');
    expect(html).toContain('Theo Brandt is first on the waitlist.');
    expect(html).toContain('Move to enrolled');
  });

  it('uses the singular when one place is free', () => {
    const html = renderToStaticMarkup(<WaitlistBanner sessionId="s1" classId="c1" free={1} first="Theo Brandt" />);
    expect(html).toContain('1 place is free.');
  });
});
