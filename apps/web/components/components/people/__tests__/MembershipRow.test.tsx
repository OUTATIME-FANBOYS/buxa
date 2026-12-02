import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PersonMembership } from '@buxa/contracts';
import { MembershipRow } from '@/components/components/people';
import { settle } from '@buxa/domain';

vi.mock('@buxa/server/composers/admin/people/revokeMembershipAction', () => ({
  revokeMembershipAction: () => settle(() => ({ status: 'idle' })),
}));

const membership = {
  id: 'm-1',
  plan: 'Full season',
  startsOn: '2027-06-01',
  endsOn: '2027-08-31',
  status: 'valid',
  revokedAt: null,
  revokedReason: null,
} as unknown as PersonMembership;

describe('MembershipRow', () => {
  it('shows the plan, the camp days and the status in words', () => {
    const html = renderToStaticMarkup(
      <MembershipRow
        membership={membership}
        personId="p-1"
        canManage={false}
        timeZone="Europe/London"
        clockFormat="24h"
      />,
    );
    expect(html).toContain('<strong>Full season</strong>');
    expect(html).toContain('1 Jun 2027 to 31 Aug 2027');
    expect(html).toContain('Valid');
    expect(html).not.toContain('Revoke');
  });
  it('puts the status pill and the Revoke button directly in the row, after the text block', () => {
    const html = renderToStaticMarkup(
      <MembershipRow membership={membership} personId="p-1" canManage timeZone="Europe/London" clockFormat="24h" />,
    );
    const start = html.indexOf('<div class="people-member-row">');
    const row = html.slice(start, html.indexOf('</li>', start));
    expect(row.indexOf('people-member-main')).toBeLessThan(row.indexOf('pill'));
    expect(row.indexOf('pill')).toBeLessThan(row.indexOf('>Revoke<'));
    expect(row).not.toContain('class="row"');
  });
  it('offers revoke behind a disclosure to managers, and says when a membership was revoked', () => {
    expect(
      renderToStaticMarkup(
        <MembershipRow membership={membership} personId="p-1" canManage timeZone="Europe/London" clockFormat="24h" />,
      ),
    ).toContain('aria-expanded="false"');
    const revoked = {
      ...membership,
      status: 'revoked',
      revokedAt: '2027-07-01T10:00:00.000Z',
      revokedReason: 'Left camp',
    } as unknown as PersonMembership;
    const html = renderToStaticMarkup(
      <MembershipRow membership={revoked} personId="p-1" canManage timeZone="Europe/London" clockFormat="24h" />,
    );
    expect(html).toContain('Revoked');
    expect(html).toContain('Left camp');
    expect(html).not.toContain('aria-expanded');
  });
});
