import { describe, expect, it } from 'vitest';
import { MAX_SESSION_SECONDS } from '../auth/verifier';
import { SESSION_IDLE_SECONDS, hardenAll } from '../session/cookies';
import { createTestIdentityProvider } from './tokens';

const now = () => Math.floor(Date.now() / 1000);

describe('a sign-in ends', () => {
  it('after the longest session, however new the access token is', async () => {
    const idp = await createTestIdentityProvider();
    const signedIn = (timestamp: number) => idp.token({ claims: { amr: [{ method: 'password', timestamp }] } });

    await expect(idp.verifier(await signedIn(now() - 3600))).resolves.toBeTruthy();
    await expect(idp.verifier(await signedIn(now() - MAX_SESSION_SECONDS - 60))).rejects.toThrow();
  });

  it('after a time without use: the session cookies never outlast the idle limit, and removals stay removals', () => {
    const [kept, removed] = hardenAll([{ options: { maxAge: 400 * 86400 } }, { options: { maxAge: 0 } }]);
    expect(kept.options.maxAge).toBe(SESSION_IDLE_SECONDS);
    expect(removed.options.maxAge).toBe(0);
  });
});
