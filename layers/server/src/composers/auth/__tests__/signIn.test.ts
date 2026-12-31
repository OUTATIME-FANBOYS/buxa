import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ROUTES } from '@buxa/shared/config/routes';
import { MAINTENANCE_MESSAGE } from '@buxa/shared';
import { signIn } from '../signIn';

// next/navigation's redirect throws; the stub throws a recognisable error so each test can see where it went.
const h = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT ${url}`);
  }),
  isServiceRefused: vi.fn(),
  requestSessionClient: vi.fn(),
  signInWithPassword: vi.fn(),
  getSession: vi.fn(),
  landingPath: vi.fn(),
  endedAccessMessage: vi.fn(),
  signOut: vi.fn(),
  resetLimits: () => {},
  requireMfa: false,
  owesSecondFactor: vi.fn(),
}));
vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers({ 'x-forwarded-for': '203.0.113.7' })) }));
vi.mock('../../../shared/runtime', async () => {
  const { createMemoryRateLimiter } = await import('../../../shared/rateLimit/limiter');
  const holder = { rateLimiter: createMemoryRateLimiter() };
  h.resetLimits = () => (holder.rateLimiter = createMemoryRateLimiter());

  return { getRuntime: () => ({ ...holder, config: { requireMfa: h.requireMfa } }) };
});
vi.mock('../secondFactor', () => ({ owesSecondFactor: h.owesSecondFactor }));
vi.mock('next/navigation', () => ({ redirect: h.redirect }));
vi.mock('../../../shared/availability', () => ({ isServiceRefused: h.isServiceRefused }));
vi.mock('../../../shared/session/endSession', () => ({ endSession: h.signOut }));
vi.mock('../../../shared/session/nextClient', () => ({ requestSessionClient: h.requestSessionClient }));
vi.mock('../../../shared/session/index', () => ({ getSession: h.getSession }));
vi.mock('../../home/landingPath', () => ({ landingPath: h.landingPath }));
vi.mock('../../../shared/auth/endedAccess', () => ({ endedAccessMessage: h.endedAccessMessage }));

const form = (email: string, password: string) => {
  const data = new FormData();
  data.set('email', email);
  data.set('password', password);

  return data;
};
const idle = { status: 'idle' } as const;

describe('signIn action', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.resetLimits();
    h.requireMfa = false;
    h.isServiceRefused.mockResolvedValue(false);
    h.requestSessionClient.mockResolvedValue({
      auth: { signInWithPassword: h.signInWithPassword, signOut: h.signOut },
    });
    h.endedAccessMessage.mockResolvedValue(null);
    h.getSession.mockResolvedValue(null);
    h.landingPath.mockResolvedValue(ROUTES.camp);
  });

  it('shows the maintenance message while the service refuses', async () => {
    h.isServiceRefused.mockResolvedValueOnce(true);
    expect(await signIn(idle, form('a@b.co', 'x'))).toEqual({ status: 'error', message: MAINTENANCE_MESSAGE });
    expect(h.signInWithPassword).not.toHaveBeenCalled();
  });
  it('returns field errors for an invalid form without calling the auth service', async () => {
    const state = await signIn(idle, form('nope', ''));
    expect(state).toMatchObject({ status: 'error', message: 'Check the highlighted fields.' });
    expect(h.signInWithPassword).not.toHaveBeenCalled();
  });
  it('says sign-in is not configured when there is no client', async () => {
    h.requestSessionClient.mockResolvedValueOnce(null);
    expect(await signIn(idle, form('a@b.co', 'x'))).toEqual({ status: 'error', message: 'Sign-in is not configured.' });
  });
  it('returns the auth error as a form message', async () => {
    h.signInWithPassword.mockResolvedValueOnce({ error: { message: 'Invalid login credentials' } });
    const state = await signIn(idle, form('a@b.co', 'wrong'));
    expect(state.status).toBe('error');
  });
  it('sends the person to their home on success when no next page is given', async () => {
    h.signInWithPassword.mockResolvedValueOnce({ error: null });
    h.landingPath.mockResolvedValueOnce('/parent');
    await expect(signIn(idle, form('a@b.co', 'right'))).rejects.toThrow('REDIRECT /parent');
    expect(h.signInWithPassword).toHaveBeenCalledWith({ email: 'a@b.co', password: 'right' });
    expect(h.landingPath).toHaveBeenCalledWith(null);
  });

  it('keeps the person on the sign-in page, signed out, when their access has ended', async () => {
    h.signInWithPassword.mockResolvedValueOnce({ error: null });
    h.getSession.mockResolvedValueOnce({ user: { id: 'u-1' }, memberships: [] });
    h.endedAccessMessage.mockResolvedValueOnce('Your access to Camp Lake has ended. Check with the camp owner.');
    const state = await signIn(idle, form('a@b.co', 'right'));
    expect(state).toEqual({
      status: 'error',
      message: 'Your access to Camp Lake has ended. Check with the camp owner.',
    });
    expect(h.signOut).toHaveBeenCalledTimes(1);
    expect(h.redirect).not.toHaveBeenCalled();
  });

  it('does not stop a person who follows an invite link, even with ended access', async () => {
    h.signInWithPassword.mockResolvedValueOnce({ error: null });
    h.getSession.mockResolvedValueOnce({ user: { id: 'u-1' }, memberships: [] });
    h.endedAccessMessage.mockResolvedValue('ended');
    const data = form('a@b.co', 'right');
    const invite = `/invite/${'a'.repeat(43)}`;
    data.set('next', invite);
    await expect(signIn(idle, data)).rejects.toThrow(`REDIRECT ${invite}`);
    expect(h.signOut).not.toHaveBeenCalled();
  });

  it('sends the camp home when the person is a camp member and no next page is given', async () => {
    h.signInWithPassword.mockResolvedValueOnce({ error: null });
    const session = { user: { id: 'u-1' } };
    h.getSession.mockResolvedValueOnce(session);
    await expect(signIn(idle, form('a@b.co', 'right'))).rejects.toThrow(`REDIRECT ${ROUTES.camp}`);
    expect(h.landingPath).toHaveBeenCalledWith(session);
  });

  it('an explicit invite link still wins over the home', async () => {
    h.signInWithPassword.mockResolvedValueOnce({ error: null });
    const data = form('a@b.co', 'right');
    const token = 'a'.repeat(43);
    data.set('next', `/invite/${token}`);
    await expect(signIn(idle, data)).rejects.toThrow(`REDIRECT /invite/${token}`);
    expect(h.landingPath).not.toHaveBeenCalled();
  });

  it('ignores a next value that is not an allowed page, and uses the home', async () => {
    h.signInWithPassword.mockResolvedValueOnce({ error: null });
    h.landingPath.mockResolvedValueOnce('/parent');
    const data = form('a@b.co', 'right');
    data.set('next', 'https://example.com/steal');
    await expect(signIn(idle, data)).rejects.toThrow('REDIRECT /parent');
  });

  it('refuses the 11th wrong password for one email, without asking the identity provider', async () => {
    h.signInWithPassword.mockResolvedValue({ error: { message: 'Invalid login credentials' } });
    for (let i = 0; i < 10; i += 1) {
      await signIn(idle, form('a@b.co', 'wrong'));
    }
    const state = await signIn(idle, form('A@b.co', 'wrong'));
    expect(state).toMatchObject({ status: 'error' });
    expect((state as { message: string }).message).toMatch(/^Too many requests/);
    expect(h.signInWithPassword).toHaveBeenCalledTimes(10);
  });

  it('asks for the second factor before anything else when the person owes one', async () => {
    h.signInWithPassword.mockResolvedValueOnce({ error: null });
    h.getSession.mockResolvedValueOnce({ user: { id: 'u-1' }, memberships: [], secondStepRequired: true });
    await expect(signIn(idle, form('a@b.co', 'right'))).rejects.toThrow(`REDIRECT ${ROUTES.twoStep}`);
    expect(h.endedAccessMessage).not.toHaveBeenCalled();
  });
});
