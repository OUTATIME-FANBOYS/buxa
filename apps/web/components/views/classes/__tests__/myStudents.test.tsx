import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Role } from '@buxa/domain';
import { UiProvider } from '@buxa/middleware/providers/providers';
import { ConfirmDialog } from '@/components/components';
import { settle } from '@buxa/domain';
import { forbidden } from '@buxa/server/shared/http/errors';

const notFound = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
);
const session: { role: Role | 'teacher' | null } = vi.hoisted(() => ({ role: 'teacher' }));
const services = vi.hoisted(() => ({
  classes: { listMyStudents: vi.fn() },
  attendance: { onSite: vi.fn() },
}));

vi.mock('next/navigation', () => ({ notFound, redirect: vi.fn() }));
vi.mock('@buxa/server/shared/runtime', () => ({ getRuntime: () => ({ services }) }));
vi.mock('@buxa/server/composers/admin/people/camp', () => ({
  currentActor: () =>
    settle(() =>
      session.role
        ? {
            userId: 'teacher-1',
            orgId: 'o1',
            role: session.role === 'teacher' ? 'viewer' : session.role,
            instructor: session.role === 'teacher',
          }
        : null,
    ),
}));

const { MyStudents } = await import('@/components/views/classes');

const render = (node: ReactNode) => renderToStaticMarkup(<UiProvider Dialog={ConfirmDialog}>{node}</UiProvider>);

beforeEach(() => {
  vi.clearAllMocks();
  notFound.mockImplementation(() => {
    throw new Error('NEXT_NOT_FOUND');
  });
  session.role = 'teacher';
  services.classes.listMyStudents.mockResolvedValue([
    { camperId: 'p-kim', camperName: 'Kim Camp', classId: 'c-robotics', className: 'Robotics' },
    { camperId: 'p-lia', camperName: 'Lia Camp', classId: 'c-robotics', className: 'Robotics' },
  ]);
  services.attendance.onSite.mockResolvedValue([{ person: { id: 'p-kim' } }]);
});

describe('MyStudents (the teacher Students page)', () => {
  it('with check-in, renders each student with their class and whether they are on site', async () => {
    const html = render(await MyStudents());
    expect(html).toContain('Students');
    expect(html).toContain('Kim Camp');
    expect(html).toContain('Lia Camp');
    expect(html).toContain('Robotics');
    expect(html).toContain('On site');
    expect(html).toContain('Not checked in');
    expect(html).toContain('<th scope="col">Name</th>');
    expect(html).toContain('<th scope="col">Class</th>');
    expect(html).toContain('<th scope="col">Status</th>');
  });

  it('shows the empty state when no one is enrolled in the teacher classes', async () => {
    services.classes.listMyStudents.mockResolvedValue([]);
    const html = render(await MyStudents());
    expect(html).toContain('No one is enrolled in your classes yet.');
  });

  it('is not found for a teacher without the check-in option (the service refuses), so no student renders', async () => {
    services.classes.listMyStudents.mockRejectedValue(forbidden('Your role cannot do this'));
    await expect(MyStudents()).rejects.toThrow('NEXT_NOT_FOUND');
    expect(services.attendance.onSite).not.toHaveBeenCalled();
  });

  it('is not found for staff, without reading any student', async () => {
    session.role = 'staff';
    await expect(MyStudents()).rejects.toThrow('NEXT_NOT_FOUND');
    expect(services.classes.listMyStudents).not.toHaveBeenCalled();
  });

  it('is not found when there is no signed-in camp person', async () => {
    session.role = null;
    await expect(MyStudents()).rejects.toThrow('NEXT_NOT_FOUND');
  });
});
