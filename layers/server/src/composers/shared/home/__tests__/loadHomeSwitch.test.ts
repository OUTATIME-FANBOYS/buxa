import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HomeFacts } from '@buxa/domain';
import type { Session } from '../../../../shared/auth/session';
import { loadHomeSwitch } from '../loadHomeSwitch';

const h = vi.hoisted((): { facts: HomeFacts } => ({ facts: { camps: [], guardian: false } }));
vi.mock('../landingPath', () => ({ homeFactsFor: () => Promise.resolve(h.facts) }));

const session = { user: { id: 'u-1' }, memberships: [] } as unknown as Session;
const withFacts = (facts: HomeFacts) => {
  h.facts = facts;
};

describe('loadHomeSwitch', () => {
  beforeEach(() => withFacts({ camps: [], guardian: false }));

  it('is null for a person with one portal, so the menu shows no switch', async () => {
    withFacts({ camps: [], guardian: true });
    expect(await loadHomeSwitch(session)).toBeNull();
    withFacts({ camps: [{ access: 'admin', personRoles: [] }], guardian: false });
    expect(await loadHomeSwitch(session)).toBeNull();
  });

  it('lists every portal a parent who teaches can use, with the one in use', async () => {
    withFacts({ camps: [{ access: 'viewer', personRoles: ['instructor'] }], guardian: true });
    expect(await loadHomeSwitch(session)).toEqual({ current: 'teacher', options: ['teacher', 'family'] });
  });

  it('shows the stored choice as current while it still qualifies', async () => {
    withFacts({ camps: [{ access: 'owner', personRoles: [] }], guardian: true, preferred: 'family' });
    expect(await loadHomeSwitch(session)).toEqual({ current: 'family', options: ['camp', 'family'] });
  });
});
