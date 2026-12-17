import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor } from '@buxa/domain';
import { forbidden } from '../../../../shared/http/errors';

const h = vi.hoisted(() => ({
  classes: { listMyStudents: vi.fn() },
  attendance: { onSite: vi.fn() },
}));
vi.mock('../../../../shared/runtime', () => ({ getRuntime: () => ({ services: h }) }));

const { loadMyStudents } = await import('../loadMyStudents');

const teacher: Actor = {
  userId: 'u-teacher',
  orgId: 'o1',
  role: 'viewer',
  instructor: true,
  options: ['instructor.check_in_out'],
};
const staff: Actor = { userId: 'u-staff', orgId: 'o1', role: 'staff', instructor: false };

const KIM = { camperId: 'p-kim', camperName: 'Kim Camp', classId: 'c-robotics', className: 'Robotics' };
const LIA = { camperId: 'p-lia', camperName: 'Lia Camp', classId: 'c-robotics', className: 'Robotics' };

beforeEach(() => {
  vi.clearAllMocks();
});

describe('loadMyStudents', () => {
  it('marks each student on site or not, from the teacher own on-site read', async () => {
    h.classes.listMyStudents.mockResolvedValue([KIM, LIA]);
    h.attendance.onSite.mockResolvedValue([{ person: { id: 'p-kim' } }]);

    expect(await loadMyStudents(teacher)).toEqual({
      ok: true,
      value: [
        { ...KIM, onSite: true },
        { ...LIA, onSite: false },
      ],
    });
    expect(h.attendance.onSite).toHaveBeenCalledWith(teacher);
  });

  it('returns only the narrow fields: no contact, age-alert, medical or notes key', async () => {
    h.classes.listMyStudents.mockResolvedValue([KIM]);
    h.attendance.onSite.mockResolvedValue([]);

    const outcome = await loadMyStudents(teacher);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(Object.keys(outcome.value[0]).sort()).toEqual(
        ['camperId', 'camperName', 'className', 'classId', 'onSite'].sort(),
      );
    }
  });

  it('is not found for anyone outside the instructor view, and nothing is read', async () => {
    expect(await loadMyStudents(staff)).toEqual({ ok: false, reason: 'not-found' });
    expect(h.classes.listMyStudents).not.toHaveBeenCalled();
    expect(h.attendance.onSite).not.toHaveBeenCalled();
  });

  it('is forbidden (no students, no on-site read) when the service refuses a teacher without the check-in option', async () => {
    h.classes.listMyStudents.mockRejectedValue(forbidden('Your role cannot do this'));

    expect(await loadMyStudents(teacher)).toEqual({ ok: false, reason: 'forbidden' });
    expect(h.attendance.onSite).not.toHaveBeenCalled();
  });
});
