import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ROUTES } from '@buxa/shared/config/routes';
import { signOut } from '../signOut';
import { settle } from '@buxa/domain';

const h = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT ${url}`);
  }),
  cookieDelete: vi.fn(),
  cookieNames: ['sb-ref-auth-token.0', 'sb-ref-auth-token.1', 'other'],
  warn: vi.fn(),
  requestSessionClient: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock('next/navigation', () => ({ redirect: h.redirect }));
vi.mock('next/headers', () => ({
  cookies: () => settle(() => ({ delete: h.cookieDelete, getAll: () => h.cookieNames.map(name => ({ name })) })),
}));
vi.mock('../../../shared/runtime', () => ({ getRuntime: () => ({ log: { warn: h.warn } }) }));
vi.mock('../../../shared/session', () => ({ CAMP_COOKIE: 'buxa-camp' }));
vi.mock('../../../shared/session/nextClient', () => ({ requestSessionClient: h.requestSessionClient }));

describe('signOut action', () => {
  beforeEach(() => vi.clearAllMocks());

  it('ends the auth session, forgets the camp and lands on sign-in', async () => {
    h.requestSessionClient.mockResolvedValueOnce({ auth: { signOut: h.signOut } });
    await expect(signOut()).rejects.toThrow(`REDIRECT ${ROUTES.signIn}`);
    expect(h.signOut).toHaveBeenCalledTimes(1);
    expect(h.cookieDelete).toHaveBeenCalledWith('buxa-camp');
  });
  it('still clears the camp and redirects when there is no auth client', async () => {
    h.requestSessionClient.mockResolvedValueOnce(null);
    await expect(signOut()).rejects.toThrow(`REDIRECT ${ROUTES.signIn}`);
    expect(h.cookieDelete).toHaveBeenCalledWith('buxa-camp');
  });
  it('removes every session cookie even when the identity provider refuses the revocation', async () => {
    h.signOut.mockResolvedValueOnce({ error: { name: 'AuthApiError', status: 500 } });
    h.requestSessionClient.mockResolvedValueOnce({ auth: { signOut: h.signOut } });
    await expect(signOut()).rejects.toThrow(`REDIRECT ${ROUTES.signIn}`);
    expect(h.cookieDelete).toHaveBeenCalledWith('sb-ref-auth-token.0');
    expect(h.cookieDelete).toHaveBeenCalledWith('sb-ref-auth-token.1');
    expect(h.cookieDelete).not.toHaveBeenCalledWith('other');
    expect(h.warn).toHaveBeenCalled();
  });
});
