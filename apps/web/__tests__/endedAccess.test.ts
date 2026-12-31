import { describe, expect, it, vi } from 'vitest';
import { isValidElement } from 'react';
import { settle } from '@buxa/domain';

/** Someone already signed in whose access has ended sees the sign-in message in every camp shell, not a failed board load. */
const MESSAGE = 'Your access to Camp Lake has ended. Check with the camp owner whether you should still have access.';

vi.mock('@buxa/server/shared/session/index', () => ({
  requireSession: () => settle(() => ({ user: { id: 'u-1', name: 'Rosa', email: 'rosa@example.com' } })),
  getCurrentCamp: () => Promise.reject(new Error('the shell must stop before loading a camp')),
  toActor: vi.fn(),
}));
vi.mock('@buxa/server/shared/auth/endedAccess', () => ({ endedAccessMessage: () => settle(() => MESSAGE) }));
vi.mock('@/actions/camp', () => ({ listArchivedCamps: vi.fn() }));

const layouts = {
  work: () => import('@/app/(app)/camp/(work)/layout'),
  admin: () => import('@/app/(app)/camp/(admin)/layout'),
  operations: () => import('@/app/(app)/camp/(operations)/layout'),
};

describe('ended access for a signed-in person', () => {
  it.each(Object.entries(layouts))('the %s shell shows the message', { timeout: 60_000 }, async (_name, load) => {
    const { default: Layout } = await load();
    const shown: unknown = await Layout({ children: null });

    expect(isValidElement<{ message: string }>(shown) && shown.props.message).toBe(MESSAGE);
  });
});
