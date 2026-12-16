import { describe, expect, it } from 'vitest';
import { navGroupsFor } from '../navItems';

/** The teaching view: a viewer whose person is an instructor. It sees its own class screens only. */
const teaching = { role: 'viewer' as const, teaching: true };

describe('teaching view sidebar', () => {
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

  it('shows My classes only in the teaching view', () => {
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
});
