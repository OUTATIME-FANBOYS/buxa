import { describe, expect, it } from 'vitest';
import { authenticate } from '../auth/authenticate';
import { sessionFromToken } from '../auth/sessionFromToken';
import { createLogger } from '../log';
import { InMemoryStore } from './fakes';
import { createTestIdentityProvider } from './tokens';
import { personWithCamps } from '../session/__tests__/support';

const log = createLogger('silent');

async function setUp() {
  const idp = await createTestIdentityProvider();
  const data = new InMemoryStore();
  const sub = crypto.randomUUID();
  await personWithCamps(data, sub, ['Pine Lake']); // the owner of it
  const deps = { verifier: idp.verifier, users: data.asRepositories().users, requireMfa: true };
  const token = (aal: string) => idp.token({ sub, claims: { aal } });

  return { deps, token };
}

describe('second factor for owners, admins and staff (BUXA_REQUIRE_MFA)', () => {
  it('leaves the camps out of a session with one factor, and keeps them with two', async () => {
    const { deps, token } = await setUp();
    const one = await sessionFromToken(await token('aal1'), deps, log);
    expect(one.secondStepRequired).toBe(true);
    expect(one.memberships).toEqual([]);

    const two = await sessionFromToken(await token('aal2'), deps, log);
    expect(two.secondStepRequired).toBeUndefined();
    expect(two.memberships).toHaveLength(1);
  });

  it('answers 403 on the API with one factor', async () => {
    const { deps, token } = await setUp();
    const headers = async (aal: string) => new Headers({ authorization: `Bearer ${await token(aal)}` });
    await expect(authenticate(await headers('aal1'), deps, log)).rejects.toMatchObject({ statusCode: 403 });
    await expect(authenticate(await headers('aal2'), deps, log)).resolves.toBeTruthy();
  });

  it('asks nothing while the flag is off', async () => {
    const { deps, token } = await setUp();
    const session = await sessionFromToken(await token('aal1'), { ...deps, requireMfa: false }, log);
    expect(session.memberships).toHaveLength(1);
  });
});
