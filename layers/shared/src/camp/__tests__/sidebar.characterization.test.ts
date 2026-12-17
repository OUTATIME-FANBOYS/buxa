import { describe, expect, it } from 'vitest';
import type { Role } from '@buxa/domain';
import { navGroupsFor, type NavViewer } from '../navItems';

/**
 * Characterization test: pins what the sidebar shows today for every access level and every teaching-view option set. It builds
 * the viewer the way the layouts do now (role, teaching, projectAccess, checkInAccess). The sidebar refactor (permissions drive the
 * sidebar) must keep this snapshot unchanged; only `viewerFor` should change, to take the new viewer shape.
 */

const optionSets: readonly (readonly string[])[] = [
  [],
  ['instructor.check_in_out'],
  ['projects.read'],
  ['instructor.check_in_out', 'projects.read'],
];

const viewerFor = (role: Role | null, teaching: boolean, options: readonly string[] = []): NavViewer | null => {
  if (role === null) {
    return null;
  }

  return {
    role,
    teaching,
    projectAccess: teaching && options.includes('projects.read'),
    checkInAccess: teaching && options.includes('instructor.check_in_out'),
  };
};

const outline = (viewer: NavViewer | null) =>
  navGroupsFor(viewer).map(group => ({
    label: group.label,
    items: group.items.map(item => `${item.label} -> ${item.href}${item.under ? ` (under ${item.under})` : ''}`),
  }));

describe('sidebar (characterization)', () => {
  it('pins the sidebar for no camp, every access level, and every teaching option set', () => {
    const cases: { label: string; viewer: NavViewer | null }[] = [{ label: 'no camp', viewer: null }];
    for (const role of ['owner', 'admin', 'staff', 'viewer'] as const) {
      cases.push({ label: role, viewer: viewerFor(role, false) });
    }
    for (const options of optionSets) {
      cases.push({
        label: `viewer instructor options=[${options.join(',')}]`,
        viewer: viewerFor('viewer', true, options),
      });
    }

    expect(cases.map(({ label, viewer }) => ({ label, groups: outline(viewer) }))).toMatchSnapshot();
  });
});
