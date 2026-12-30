import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { KioskScreen } from '@/components/components/attendance/gate';

vi.mock('@/actions/kiosk', () => ({ checkInAtKiosk: vi.fn(), closeKiosk: vi.fn(), redeemKioskCode: vi.fn() }));
vi.mock('@/actions/gate', () => ({}));

describe('KioskScreen', () => {
  it('starts with the QR code beside an empty keypad', () => {
    const html = renderToStaticMarkup(
      <KioskScreen token="t" campName="Camp Birchwood" sessionName="Summer Session" qr={{ size: 1, d: '' }} />,
    );

    expect(html).toContain('Welcome to Camp Birchwood');
    expect(html).toContain('Scan with your phone');
    expect(html).toContain('0 of 4 digits entered');
    expect(html).toContain('Delete the last digit');
  });
});
