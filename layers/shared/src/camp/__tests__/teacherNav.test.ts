import { describe, expect, it } from 'vitest';
import type { MemberOption } from '@buxa/domain';
import { ROUTES } from '../../config/routes';
import { isActive, navGroupsFor, navViewerOf } from '../navItems';

/** The instructor view: a viewer whose person is an instructor, with the given options. It sees its own class screens only. */
const instructorWith = (options: readonly MemberOption[] = []) =>
  navViewerOf({ role: 'viewer', instructor: true, options });

const labelsOf = (viewer: ReturnType<typeof navViewerOf>) =>
  navGroupsFor(viewer).flatMap(group => group.items.map(item => item.label));

describe('instructor view sidebar', () => {
  it('shows My classes and nothing else with the portal off (owner decision P1: the instructor sidebar is Home and My classes alone)', () => {
    const groups = navGroupsFor(instructorWith());
    expect(labelsOf(instructorWith())).toEqual(['My classes']);
    expect(groups.map(group => group.label)).toEqual(['Operations']);
  });

  it('with the projects.read option, adds the Work items and keeps every other instructor item hidden', () => {
    const groups = navGroupsFor(instructorWith(['projects.read']));
    expect(groups.flatMap(group => group.items.map(item => item.label))).toEqual([
      'My classes',
      'My tasks',
      'Projects',
      'Boards',
      'Calendar',
    ]);
    expect(groups.map(group => group.label)).toEqual(['Operations', 'Work']);
    expect(groups.map(group => group.label)).not.toContain('Admin');
    expect(labelsOf(instructorWith(['projects.read']))).not.toContain('Attendance');
  });

  it('an instructor without the projects.read option keeps the class-only sidebar', () => {
    expect(labelsOf(instructorWith([]))).toEqual(['My classes']);
  });

  it('the projects.read option does not change the sidebar of anyone who is not an instructor', () => {
    const plain = navGroupsFor(navViewerOf({ role: 'viewer', instructor: false, options: [] }));
    const withOption = navGroupsFor(navViewerOf({ role: 'viewer', instructor: false, options: ['projects.read'] }));
    expect(withOption).toEqual(plain);
  });

  it('shows My classes only in the instructor view', () => {
    for (const role of ['owner', 'admin', 'staff', 'viewer'] as const) {
      const labels = labelsOf(navViewerOf({ role, instructor: false }));
      expect(labels).not.toContain('My classes');
    }
    expect(labelsOf(null)).not.toContain('My classes');
  });

  it('keeps the staff sidebar unchanged', () => {
    const labels = labelsOf(navViewerOf({ role: 'staff', instructor: false }));
    expect(labels).toContain('People');
    expect(labels).toContain('Attendance');
    expect(labels).toContain('My tasks');
  });

  it('a plain viewer (not an instructor) keeps the viewer sidebar, without My classes', () => {
    const labels = labelsOf(navViewerOf({ role: 'viewer', instructor: false }));
    expect(labels).not.toContain('My classes');
    expect(labels).toContain('Sessions');
    expect(labels).toContain('My tasks');
  });

  describe('Students and Check-in', () => {
    it('are shown to an instructor with check-in, after My classes', () => {
      expect(labelsOf(instructorWith(['instructor.check_in_out']))).toEqual(['My classes', 'Students', 'Check-in']);
    });

    it('are not shown to an instructor without check-in', () => {
      expect(labelsOf(instructorWith([]))).toEqual(['My classes']);
    });

    it('are shown with project access too, and the project items keep their own permission', () => {
      expect(labelsOf(instructorWith(['instructor.check_in_out', 'projects.read']))).toEqual([
        'My classes',
        'Students',
        'Check-in',
        'My tasks',
        'Projects',
        'Boards',
        'Calendar',
      ]);
      expect(labelsOf(instructorWith(['instructor.check_in_out']))).toEqual(['My classes', 'Students', 'Check-in']);
    });

    it('shows Check-in flat for an instructor, not indented under the hidden Attendance parent', () => {
      const checkIn = navGroupsFor(instructorWith(['instructor.check_in_out']))
        .flatMap(group => group.items)
        .find(item => item.label === 'Check-in');
      expect(checkIn?.under).toBeUndefined();
    });

    it('keeps Check-in indented under Attendance for staff, who see Attendance', () => {
      const checkIn = navGroupsFor(navViewerOf({ role: 'staff', instructor: false }))
        .flatMap(group => group.items)
        .find(item => item.label === 'Check-in');
      expect(checkIn?.under).toBe(ROUTES.attendance);
    });

    it('is never shown to a non-instructor, whatever their options (staff keep Attendance, not Students)', () => {
      for (const role of ['owner', 'admin', 'staff', 'viewer'] as const) {
        expect(labelsOf(navViewerOf({ role, instructor: false, options: ['instructor.check_in_out'] }))).not.toContain(
          'Students',
        );
      }
      expect(labelsOf(null)).not.toContain('Students');
    });

    it('an instructor never sees Reports, Help, Team access, People or Attendance, even with check-in and project access', () => {
      const labels = labelsOf(instructorWith(['instructor.check_in_out', 'projects.read']));
      expect(labels).not.toContain('Reports');
      expect(labels).not.toContain('Help');
      expect(labels).not.toContain('Team access');
      expect(labels).not.toContain('People');
      expect(labels).not.toContain('Attendance');
    });
  });
});

describe('the teacher home item (the instructor sidebar Home, behind BUXA_INSTRUCTOR_PORTAL)', () => {
  const homeItem = (viewer: ReturnType<typeof navViewerOf>) =>
    navGroupsFor(viewer)
      .flatMap(group => group.items)
      .find(item => item.label === 'Home');

  it('links to the teacher home when the portal flag is on, with or without board access', () => {
    expect(homeItem(navViewerOf({ role: 'viewer', instructor: true, options: [] }, true))).toMatchObject({
      href: ROUTES.portal,
      exact: true,
    });
    expect(homeItem(navViewerOf({ role: 'viewer', instructor: true, options: ['projects.read'] }, true))).toMatchObject(
      {
        href: ROUTES.portal,
      },
    );
  });

  it('is absent when the portal flag is off', () => {
    expect(
      homeItem(navViewerOf({ role: 'viewer', instructor: true, options: ['projects.read'] }, false)),
    ).toBeUndefined();
  });

  it('is selected on the teacher home and on nothing else in the instructor sidebar', () => {
    const items = navGroupsFor(
      navViewerOf({ role: 'viewer', instructor: true, options: ['projects.read', 'instructor.check_in_out'] }, true),
    ).flatMap(group => group.items);
    const selected = (pathname: string) => items.filter(item => isActive(pathname, item)).map(item => item.label);

    expect(selected(ROUTES.portal)).toEqual(['Home']);
    expect(selected(`${ROUTES.portal}/classes/class-1`)).not.toContain('Home');
    expect(selected(ROUTES.myClasses)).toEqual(['My classes']);
  });
});
