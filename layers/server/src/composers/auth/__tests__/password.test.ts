import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RESET_SENT_MESSAGE, LINK_USED_MESSAGE } from '@buxa/shared';
import { ROUTES } from '@buxa/shared/config/routes';
import { changePassword } from '../changePassword';
import { confirmEmailLink } from '../confirmEmailLink';
import { requestPasswordReset } from '../requestPasswordReset';
import { setNewPassword } from '../setNewPassword';

const h = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT ${url}`);
  }),
  resetPasswordForEmail: vi.fn(),
  verifyOtp: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
  assurance: vi.fn(),
  checkPassword: vi.fn(),
}));
vi.mock('next/navigation', () => ({ redirect: h.redirect }));
vi.mock('../throttle', () => ({ throttled: () => Promise.resolve(null) }));
vi.mock('../../../shared/availability', () => ({ isServiceRefused: () => Promise.resolve(false) }));
vi.mock('../../../shared/runtime', () => ({ getRuntime: () => ({ log: { warn: vi.fn() } }) }));
vi.mock('../../../shared/session/index', () => {
  const session = () => Promise.resolve({ user: { id: 'u-1', email: 'a@b.co' }, memberships: [] });

  return { getSession: session, requireSession: session };
});
vi.mock('../../../shared/session/nextClient', () => ({
  requestSessionClient: () =>
    Promise.resolve({
      auth: {
        resetPasswordForEmail: h.resetPasswordForEmail,
        verifyOtp: h.verifyOtp,
        updateUser: h.updateUser,
        signOut: h.signOut,
        mfa: { getAuthenticatorAssuranceLevel: h.assurance },
      },
    }),
}));
vi.mock('../../../shared/session/supabaseClient', () => ({
  createSessionClient: () => ({ auth: { signInWithPassword: h.checkPassword, signOut: vi.fn() } }),
}));

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) {
    data.set(k, v);
  }

  return data;
};
const idle = { status: 'idle' } as const;
const NEW = 'a-long-new-password';
const provedBy = (method: string, secondsAgo = 0) =>
  h.assurance.mockResolvedValue({
    data: {
      currentLevel: 'aal1',
      nextLevel: 'aal1',
      currentAuthenticationMethods: [{ method, timestamp: Date.now() / 1000 - secondsAgo }],
    },
  });

beforeEach(() => {
  vi.clearAllMocks();
  h.resetPasswordForEmail.mockResolvedValue({ error: null });
  h.verifyOtp.mockResolvedValue({ error: null });
  h.updateUser.mockResolvedValue({ error: null });
  h.signOut.mockResolvedValue({ error: null });
  h.checkPassword.mockResolvedValue({ error: null });
  provedBy('password');
});

describe('password reset', () => {
  it('answers the same whether or not the address has an account', async () => {
    h.resetPasswordForEmail.mockResolvedValueOnce({ error: { name: 'AuthApiError' } });
    const expected = { status: 'success', message: RESET_SENT_MESSAGE };
    expect(await requestPasswordReset(idle, form({ email: 'a@b.co' }))).toEqual(expected);
    expect(await requestPasswordReset(idle, form({ email: 'c@d.co' }))).toEqual(expected);
  });

  it('spends the emailed token, then leads to the new password page', async () => {
    await expect(confirmEmailLink(idle, form({ type: 'recovery', token_hash: 'abc' }))).rejects.toThrow(
      `REDIRECT ${ROUTES.newPassword}`,
    );
    expect(h.verifyOtp).toHaveBeenCalledWith({ type: 'recovery', token_hash: 'abc' });
    h.verifyOtp.mockResolvedValueOnce({ error: { name: 'AuthApiError' } });
    expect(await confirmEmailLink(idle, form({ type: 'recovery', token_hash: 'abc' }))).toEqual({
      status: 'error',
      message: LINK_USED_MESSAGE,
    });
  });

  it('sets a password only right after a reset link, and ends other sessions', async () => {
    expect((await setNewPassword(idle, form({ password: NEW }))).status).toBe('error');
    provedBy('otp', 3600);
    expect((await setNewPassword(idle, form({ password: NEW }))).status).toBe('error');
    expect(h.updateUser).not.toHaveBeenCalled();

    provedBy('otp');
    await expect(setNewPassword(idle, form({ password: NEW }))).rejects.toThrow(`REDIRECT ${ROUTES.camp}`);
    expect(h.signOut).toHaveBeenCalledWith({ scope: 'others' });
  });

  it('refuses a password under 12 characters', async () => {
    provedBy('otp');
    expect((await setNewPassword(idle, form({ password: 'elevenchars' }))).status).toBe('error');
    expect(h.updateUser).not.toHaveBeenCalled();
  });
});

describe('password change', () => {
  const change = () => changePassword(idle, form({ currentPassword: 'old-password', password: NEW }));

  it('needs the current password', async () => {
    h.checkPassword.mockResolvedValueOnce({ error: { message: 'Invalid login credentials' } });
    expect((await change()).status).toBe('error');
    expect(h.updateUser).not.toHaveBeenCalled();
  });

  it('changes it and ends other sessions', async () => {
    expect((await change()).status).toBe('success');
    expect(h.updateUser).toHaveBeenCalledWith({ password: NEW, current_password: 'old-password' });
    expect(h.signOut).toHaveBeenCalledWith({ scope: 'others' });
  });
});
