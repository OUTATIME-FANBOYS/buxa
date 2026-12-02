import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { CheckInConsole } from '@/components/components/attendance';
import { settle } from '@buxa/domain';

vi.mock('@buxa/server/composers/operations/attendance/searchPeople', () => ({
  searchPeopleAction: () => settle(() => ({ kind: 'ok', value: [] })),
}));
vi.mock('@buxa/server/composers/operations/attendance/scanCode', () => ({
  scanCodeAction: () => settle(() => ({ kind: 'ok', value: { kind: 'unknown' } })),
}));

describe('CheckInConsole', () => {
  it('lays out the camera button, the result, the name search and the live announcement, with no scan field', () => {
    const html = renderToStaticMarkup(
      <CheckInConsole timeZone="Europe/London" clockFormat="24h" canOverride={false} sessions={[]} />,
    );
    expect(html).toContain('Scan with camera');
    expect(html).not.toContain('id="scan-code"');
    expect(html).not.toContain('type a code');
    expect(html).toContain('aria-label="Result"');
    expect(html).toContain('aria-label="Find a person"');
    expect(html).toContain('role="status"');
    expect(html).toContain('Ready for the next person');
  });
});
