import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { HouseholdMember } from '@buxa/contracts';
import { HouseholdMemberRow } from '@/components/components/people';
import { settle } from '@buxa/domain';

vi.mock('@buxa/server/composers/people/unlinkHouseholdAction', () => ({
  unlinkHouseholdAction: () => settle(() => ({ status: 'idle' })),
}));

const member = {
  personId: 'p-2',
  givenName: 'Jo',
  familyName: 'Cole',
  relationship: 'Mother',
  roles: ['guardian'] as const,
  isGuardian: true,
  canPickup: true,
} as unknown as HouseholdMember;

describe('HouseholdMemberRow', () => {
  it('links the member to their record, tags their responsibility, and shows the relationship as text', () => {
    const html = renderToStaticMarkup(<HouseholdMemberRow member={member} householdId="h-1" canUpdate={false} />);
    expect(html).toContain('href="/camp/people/p-2"');
    expect(html).toContain('Jo Cole');
    expect(html).toContain('Guardian, can collect the child');
    expect(html).toContain('Mother');
    expect(html).not.toContain('Unlink');
  });
  it('tags a guardian who cannot collect, and a parent who is not a guardian, in the Responsibility words', () => {
    const render = (over: Partial<HouseholdMember>) =>
      renderToStaticMarkup(<HouseholdMemberRow member={{ ...member, ...over }} householdId="h-1" canUpdate={false} />);
    expect(render({ isGuardian: true, canPickup: false })).toContain('Guardian, no pick-up');
    expect(render({ isGuardian: false, canPickup: false })).toContain('Parent, not a guardian');
  });
  it('tags a camper as Child, whatever their relationship text says', () => {
    const html = renderToStaticMarkup(
      <HouseholdMemberRow
        member={{ ...member, roles: ['camper'], relationship: 'Son', isGuardian: false, canPickup: false }}
        householdId="h-1"
        canUpdate={false}
      />,
    );
    expect(html).toContain('Child');
    expect(html).toContain('Son');
    expect(html).not.toContain('not a guardian');
  });
});
