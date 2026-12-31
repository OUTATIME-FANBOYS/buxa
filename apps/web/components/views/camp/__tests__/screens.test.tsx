import * as React from 'react';
import { Children, isValidElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Membership } from '@buxa/contracts';
import type { Role } from '@buxa/domain';
import { settle } from '@buxa/domain';
import { navViewerOf } from '@buxa/shared';

const notFound = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
);
const session = vi.hoisted(() => ({
  current: null as null | { user: { id: string; email: string; name: string }; memberships: Membership[] },
  camp: null as Membership | null,
}));
const users = vi.hoisted(() => ({
  memberOptionsIn: vi.fn(() => Promise.resolve([])),
  isInstructorIn: vi.fn(() => Promise.resolve(false)),
  memberOptionsOf: vi.fn(() => Promise.resolve([])),
  volunteerKindOf: vi.fn(() => Promise.resolve(null)),
}));
const orgs = vi.hoisted(() => ({
  getCamp: vi.fn(() =>
    settle(() => ({ id: 'o1', name: 'Sunrise', slug: 'sunrise', createdAt: '2026-03-04T10:00:00Z', memberCount: 2 })),
  ),
  listMembers: vi.fn(() =>
    settle(() => ({
      members: [
        {
          id: 'u1',
          name: 'Maya Chen',
          email: 'maya@example.com',
          role: 'owner',
          instructor: false,
          personRoles: [] as string[],
          personId: null,
          familyMissing: [],
        },
        {
          id: 'u2',
          name: 'Sam Lee',
          email: 'sam@example.com',
          role: 'viewer',
          instructor: false,
          personRoles: [] as string[],
          personId: null,
          familyMissing: [],
        },
      ],
    })),
  ),
}));

vi.mock('next/navigation', () => ({
  notFound,
  usePathname: () => '/camp',
  useRouter: () => ({ push() {}, refresh() {} }),
}));
vi.mock('@buxa/server/shared/runtime', () => ({
  getRuntime: () => ({ services: { orgs }, repositories: { users }, config: { parentPortal: true } }),
}));
vi.mock('@buxa/server/shared/session/index', () => ({
  requireSession: () => settle(() => session.current),
  getCurrentCamp: () => settle(() => session.camp),
  toActor: (s: { user: { id: string } }, camp: Membership) => ({
    userId: s.user.id,
    orgId: camp.orgId,
    role: camp.role,
  }),
}));
vi.mock('@buxa/server/composers/camp/selectCampAction', () => ({ selectCampAction: async () => {} }));
vi.mock('@buxa/server/composers/auth/signOut', () => ({ signOut: async () => {} }));
vi.mock('@/components/components/camp/NewCampForm', () => ({
  NewCampForm: ({ first }: { first: boolean }) => `NEW-CAMP-${first ? 'FIRST' : 'EXTRA'}`,
}));

// Vitest compiles JSX with the classic runtime, which needs React in scope.
Object.assign(globalThis, { React });

const { Members } = await import('@/components/views/camp');
const { CampFrame } = await import('@/components/views/camp');

const as = (role: Role) => {
  const camp: Membership = { orgId: 'o1', role, name: 'Sunrise', slug: 'sunrise' };
  session.current = { user: { id: 'u1', email: 'maya@example.com', name: 'Maya Chen' }, memberships: [camp] };
  session.camp = camp;
};

beforeEach(() => {
  vi.clearAllMocks();
});

const withTeacher = () =>
  settle(() => ({
    members: [
      {
        id: 'u1',
        name: 'Maya Chen',
        email: 'maya@example.com',
        role: 'owner',
        instructor: false,
        personRoles: [],
        personId: null,
        familyMissing: [],
      },
      {
        id: 'u2',
        name: 'Sam Lee',
        email: 'sam@example.com',
        role: 'viewer',
        instructor: false,
        personRoles: [],
        personId: null,
        familyMissing: [],
      },
      {
        id: 'u3',
        name: 'Ana Ruiz',
        email: 'ana@example.com',
        role: 'viewer',
        instructor: true,
        personRoles: ['instructor'],
        personId: null,
        familyMissing: [],
      },
    ],
  }));

describe('Members: the check-in switch', () => {
  it('an admin sees the switch on a teacher, and on no one else', async () => {
    as('admin');
    orgs.listMembers.mockReturnValueOnce(withTeacher());
    const html = renderToStaticMarkup(await Members());
    expect(html.match(/Check-in and check-out, for/g)).toHaveLength(1);
    expect(html).toContain('Ana');
  });

  it('an owner sees the switch on a teacher too', async () => {
    as('owner');
    orgs.listMembers.mockReturnValueOnce(withTeacher());
    const html = renderToStaticMarkup(await Members());
    expect(html.match(/Check-in and check-out, for/g)).toHaveLength(1);
  });

  it('staff and viewers get no Team access page at all, so no switch either', async () => {
    for (const role of ['staff', 'viewer'] as const) {
      as(role);
      // Team access is admins and owners only (docs/ROLES.md): the page is not found for anyone else.
      await expect(Members()).rejects.toThrow();
      expect(notFound).toHaveBeenCalled();
    }
  });
});

describe('Members', () => {
  it('lists the members with their roles for an admin', async () => {
    as('admin');
    const html = renderToStaticMarkup(await Members());
    expect(orgs.listMembers).toHaveBeenCalledWith(expect.objectContaining({ orgId: 'o1', role: 'admin' }));
    expect(html).toContain('Maya Chen');
    expect(html).toContain('2 people have access');
    expect(html).toContain('Organizer');
  });
});

const labels = (groups: readonly { items: readonly { label: string }[] }[]) =>
  groups.flatMap(g => g.items.map(i => i.label));

describe('CampFrame', () => {
  const user = {
    id: 'u1',
    email: 'maya@example.com',
    name: 'Maya Chen',
    firstName: 'Maya',
    lastName: 'Chen',
    clockFormat: null,
  };
  const camp: Membership = { orgId: 'o1', role: 'owner', name: 'Sunrise', slug: 'sunrise' };

  it('shows the page inside the frame when there is a camp', () => {
    const frame = CampFrame({
      user,
      camps: [camp],
      current: camp,
      navViewer: navViewerOf({ role: 'owner' }),
      children: 'THE-PAGE',
    });
    expect(labels(frame.props.nav)).toEqual([
      'Home',
      'Sessions',
      'Registration',
      'Waivers',
      'Attendance',
      'Check-in',
      'On site',
      'My tasks',
      'Projects',
      'Boards',
      'Calendar',
      'Stats',
      'People',
      'Team access',
    ]);
    expect(Children.toArray(frame.props.children)[0]).toBe('THE-PAGE');
  });

  it('shows first-run setup instead of the page when there is no camp', () => {
    const frame = CampFrame({ user, camps: [], current: null, children: 'THE-PAGE' });
    const first = Children.toArray(frame.props.children)[0];
    expect(isValidElement<{ first: boolean }>(first) && first.props).toEqual({ first: true });
    expect(labels(frame.props.nav)).toEqual(['Home', 'My tasks', 'Projects', 'Boards', 'Calendar']);
  });
});
