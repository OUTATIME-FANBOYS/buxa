import { describe, expect, it } from 'vitest';
import { ROUTES } from '../../config/routes';
import { navGroupsFor } from '../navItems';

/** The instructor view: a viewer whose person is an instructor. It sees its own class screens only. */
const teaching = { role: 'viewer' as const, teaching: true };

describe('instructor view sidebar', () => {
  it('shows My classes and nothing else (owner decision P1: the teaching sidebar is My classes alone)', () => {
    const groups = navGroupsFor(teaching);
    const labels = groups.flatMap(g => g.items.map(i => i.label));
    expect(labels).toEqual(['My classes']);
    expect(groups.map(g => g.label)).toEqual(['Operations']);
  });

  it('with project access (the projects.read option), adds the Work items and keeps every other teaching item hidden', () => {
    const groups = navGroupsFor({ ...teaching, projectAccess: true });
    const labels = groups.flatMap(g => g.items.map(i => i.label));
    expect(labels).toEqual(['My classes', 'My tasks', 'Projects', 'Boards', 'Calendar']);
    expect(groups.map(g => g.label)).toEqual(['Operations', 'Work']);
    expect(labels).not.toContain('Admin');
    expect(labels).not.toContain('Attendance');
  });

  it('a teacher without project access keeps the class-only sidebar even when the flag is false', () => {
    const labels = navGroupsFor({ ...teaching, projectAccess: false }).flatMap(g => g.items.map(i => i.label));
    expect(labels).toEqual(['My classes']);
  });

  it('project access does not change the sidebar of anyone who is not teaching', () => {
    const plain = navGroupsFor({ role: 'viewer', teaching: false, projectAccess: false });
    const withFlag = navGroupsFor({ role: 'viewer', teaching: false, projectAccess: true });
    expect(withFlag).toEqual(plain);
  });

  it('shows My classes only in the instructor view', () => {
    for (const role of ['owner', 'admin', 'staff', 'viewer'] as const) {
      const labels = navGroupsFor({ role, teaching: false }).flatMap(g => g.items.map(i => i.label));
      expect(labels).not.toContain('My classes');
    }
    expect(navGroupsFor(null).flatMap(g => g.items.map(i => i.label))).not.toContain('My classes');
  });

  it('keeps the staff sidebar unchanged', () => {
    const labels = navGroupsFor({ role: 'staff', teaching: false }).flatMap(g => g.items.map(i => i.label));
    expect(labels).toContain('People');
    expect(labels).toContain('Attendance');
    expect(labels).toContain('My tasks');
  });

  it('a plain viewer (not an instructor) keeps the viewer sidebar, without My classes', () => {
    const labels = navGroupsFor({ role: 'viewer', teaching: false }).flatMap(g => g.items.map(i => i.label));
    expect(labels).not.toContain('My classes');
    expect(labels).toContain('Sessions');
    expect(labels).toContain('My tasks');
  });

  describe('Students (check-in)', () => {
    const labelsOf = (viewer: Parameters<typeof navGroupsFor>[0]) =>
      navGroupsFor(viewer).flatMap(g => g.items.map(i => i.label));

    it('is shown to a teacher with check-in, after My classes, with Check-in beside it', () => {
      expect(labelsOf({ ...teaching, checkInAccess: true })).toEqual(['My classes', 'Students', 'Check-in']);
    });

    it('is not shown to a teacher without check-in (no item, the page is not reachable from the sidebar)', () => {
      expect(labelsOf({ ...teaching, checkInAccess: false })).toEqual(['My classes']);
      expect(labelsOf(teaching)).toEqual(['My classes']);
    });

    it('is shown with project access too, and the project items keep their own gate', () => {
      expect(labelsOf({ ...teaching, checkInAccess: true, projectAccess: true })).toEqual([
        'My classes',
        'Students',
        'Check-in',
        'My tasks',
        'Projects',
        'Boards',
        'Calendar',
      ]);
      expect(labelsOf({ ...teaching, checkInAccess: true, projectAccess: false })).toEqual([
        'My classes',
        'Students',
        'Check-in',
      ]);
    });

    it('shows Check-in flat, not indented under the hidden Attendance parent', () => {
      const checkIn = navGroupsFor({ ...teaching, checkInAccess: true })
        .flatMap(g => g.items)
        .find(i => i.label === 'Check-in');
      expect(checkIn?.under).toBeUndefined();
    });

    it('keeps Check-in indented under Attendance for staff, who see Attendance', () => {
      const checkIn = navGroupsFor({ role: 'staff', teaching: false })
        .flatMap(g => g.items)
        .find(i => i.label === 'Check-in');
      expect(checkIn?.under).toBe(ROUTES.attendance);
    });

    it('is never shown to a non-teacher, whatever the flag says (staff keep Attendance, not Students)', () => {
      for (const role of ['owner', 'admin', 'staff', 'viewer'] as const) {
        expect(labelsOf({ role, teaching: false, checkInAccess: true })).not.toContain('Students');
      }
      expect(labelsOf(null)).not.toContain('Students');
    });

    it('a teacher never sees Reports or Help, even with check-in and project access', () => {
      const labels = labelsOf({ ...teaching, checkInAccess: true, projectAccess: true });
      expect(labels).not.toContain('Reports');
      expect(labels).not.toContain('Help');
      expect(labels).not.toContain('Team access');
      expect(labels).not.toContain('People');
      expect(labels).not.toContain('Attendance');
    });
  });
});
