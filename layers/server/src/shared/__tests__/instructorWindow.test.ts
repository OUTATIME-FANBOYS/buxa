import { describe, expect, it } from 'vitest';
import type { Actor } from '@buxa/domain';
import { createClassService } from '../../classes/ClassService';
import type { InMemoryClassRepository } from '../../classes/InMemoryClassRepository';
import { robotics, JULY_SESSION } from '../../classes/__tests__/fixtures';
import { createCamp, linkTeacher, thrown } from './support';

const withCheckIn = (actor: Actor): Actor => ({ ...actor, options: ['instructor.check_in_out'] });

async function build() {
  const camp = await createCamp('UTC', '2027-07-10T09:00:00Z');
  const admin = camp.actor('admin');
  const teacher = withCheckIn(camp.actor('teacher'));
  const store = camp.repos.classes as InMemoryClassRepository;
  // The store reads the camp's day from its own clock.
  const service = createClassService({ repo: store, timezoneOf: () => Promise.resolve('UTC') });
  const session = await service.createSession(admin, JULY_SESSION);
  if (!session.ok) {
    throw new Error('session');
  }
  const teacherPersonId = await linkTeacher(camp, teacher.userId);
  const series = {
    ...robotics,
    instructorIds: [teacherPersonId],
    weekdays: [1, 3],
    startsAt: '2027-07-05T09:00',
    endsAt: '2027-07-16T12:00',
  };
  const window = (startsOn: string | null, endsOn: string | null) => ({ personId: teacherPersonId, startsOn, endsOn });
  const add = async (instructorWindows?: ReturnType<typeof window>[]) => {
    const added = await service.addSeries(admin, session.value.id, { ...series, instructorWindows });
    if (!added.ok) {
      throw new Error(added.failure.message);
    }

    return added.value;
  };

  return { camp, admin, teacher, service, series, window, add };
}

/** The store's clock is the real one, so dates far in the past or future stand for "over" and "not begun". */
describe('instructor access window', () => {
  it('keeps a class with no dates, whatever day of the week it is', async () => {
    const { teacher, service, add } = await build();
    const made = await add();

    await expect(service.listMyRoster(teacher, made.anchorClassId)).resolves.toEqual([]);
  });

  it('keeps a class inside its dates', async () => {
    const { teacher, service, add, window } = await build();
    const made = await add([window('2000-01-01', '2999-12-31')]);

    await expect(service.listMyRoster(teacher, made.anchorClassId)).resolves.toEqual([]);
  });

  it.each([
    ['over', null, '2000-01-01'],
    ['not begun', '2999-01-01', null],
  ])('refuses the roster and drops the class when the dates are %s', async (_name, startsOn, endsOn) => {
    const { teacher, service, add, window } = await build();
    const made = await add([window(startsOn, endsOn)]);

    expect(await thrown(() => service.listMyRoster(teacher, made.anchorClassId))).toMatchObject({ statusCode: 403 });
    await expect(service.listMyClasses(teacher)).resolves.toMatchObject({ ok: true, value: [] });
    await expect(service.listMyStudents(teacher)).resolves.toEqual([]);
  });

  it('keeps the saved dates on an edit that does not send them, and clears them when sent blank', async () => {
    const { admin, service, add, window, series } = await build();
    const made = await add([window(null, '2999-12-31')]);

    const renamed = await service.updateSeries(admin, made.id, { ...series, name: 'Robots' });
    expect(renamed.ok && renamed.value.instructorWindows).toEqual([window(null, '2999-12-31')]);

    const cleared = await service.updateSeries(admin, made.id, {
      ...series,
      instructorWindows: [window(null, null)],
    });
    expect(cleared.ok && cleared.value.instructorWindows).toBeUndefined();
  });

  it('does not let a teacher change their own dates', async () => {
    const { admin, teacher, service, add, window, series } = await build();
    const made = await add([window(null, '2999-12-31')]);

    const saved = await service.updateSeries(teacher, made.id, {
      ...series,
      // A teacher's form posts the saved times back.
      startsAt: made.startsLocal,
      endsAt: made.endsLocal,
      instructorWindows: [window(null, null)],
    });

    expect(saved.ok ? '' : saved.failure.message).toBe('');
    const read = await service.getSeries(admin, made.id);
    expect(read.ok && read.value.instructorWindows).toEqual([window(null, '2999-12-31')]);
  });
});
