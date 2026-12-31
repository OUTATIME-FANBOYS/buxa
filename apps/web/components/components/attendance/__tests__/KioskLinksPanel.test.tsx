import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { KioskLinksPanel } from '@/components/components/attendance/gate';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/actions/kiosk', () => ({ createKioskLink: vi.fn(), revokeKioskLink: vi.fn() }));
vi.mock('@/actions/gate', () => ({}));

describe('KioskLinksPanel', () => {
  it('shows the working link of one session and offers to create the other', () => {
    const html = renderToStaticMarkup(
      <KioskLinksPanel
        sessions={[
          { id: 's1', name: 'Summer Session' },
          { id: 's2', name: 'Art Session' },
        ]}
        links={[{ linkId: 'l1', sessionId: 's1', sessionName: 'Summer Session', token: 'abc' }]}
      />,
    );

    expect(html).toContain('Link active');
    expect(html).toContain('Open check-in screen');
    expect(html).toContain('No link');
    expect(html).toContain('Create link');
    expect(html).toContain('How it works');
  });
});
