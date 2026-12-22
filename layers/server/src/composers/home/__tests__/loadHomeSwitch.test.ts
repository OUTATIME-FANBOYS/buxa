import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HomeFacts } from '@buxa/domain';
import type { Session } from '../../../shared/auth/session';
import { loadHomeSwitch } from '../loadHomeSwitch';

const h = vi.hoisted((): { facts: HomeFacts; parentPortal: boolean } => ({
  facts: { camps: [], guardian: false },
  parentPortal: true,
}));
vi.mock('../landingPath', () => ({ homeFactsFor: () => Promise.resolve(h.facts) }));
vi.mock('../../../shared/runtime', () => ({ getRuntime: () => ({ config: { parentPortal: h.parentPortal } }) }));

const session = { user: { id: 'u-1' }, memberships: [] } as unknown as Session;
const withFacts = (facts: HomeFacts) => {
  h.facts = facts;
};

describe('loadHomeSwitch', () => {
  beforeEach(() => {
    withFacts({ camps: [], guardian: false });
    h.parentPortal = true;
    process.env.BUXA_INSTRUCTOR_PORTAL = 'on';
  });

  afterEach(() => {
    delete process.env.BUXA_INSTRUCTOR_PORTAL;
  });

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

  it('offers a parent who has camp access the family portal too, whatever their camp access', async () => {
    withFacts({ camps: [{ access: 'staff', personRoles: [] }], guardian: true });
    expect(await loadHomeSwitch(session)).toEqual({ current: 'camp', options: ['camp', 'family'] });
  });

  it('does not offer a portal that is switched off', async () => {
    withFacts({ camps: [{ access: 'viewer', personRoles: ['instructor'] }], guardian: true });
    h.parentPortal = false;
    expect(await loadHomeSwitch(session)).toBeNull();
    h.parentPortal = true;
    delete process.env.BUXA_INSTRUCTOR_PORTAL;
    expect(await loadHomeSwitch(session)).toBeNull();
  });
});
