import { describe, expect, it } from 'vitest';
import { ROUTES } from '../../config/routes';
import { CAMP_NAV, PARENT_NAV_GROUPS } from '../navItems';

const parentHrefs = PARENT_NAV_GROUPS.flatMap(group => group.items.map(item => item.href));

describe('the guardian sidebar', () => {
  it('offers only the guardian screens, in order', () => {
    expect(parentHrefs).toEqual([ROUTES.parent, ROUTES.parentSchedule, ROUTES.parentAttendance, ROUTES.parentContact]);
  });

  it('shows no staff screen: nothing in it is a camp page', () => {
    const campHrefs = new Set(CAMP_NAV.map(item => item.href));
    for (const href of parentHrefs) {
      expect(campHrefs.has(href)).toBe(false);
      expect(href.startsWith('/parent')).toBe(true);
    }
  });

  it('asks for no permission, because a guardian has a guardian link and no camp membership', () => {
    for (const group of PARENT_NAV_GROUPS) {
      for (const item of group.items) {
        expect(item.requires).toBeUndefined();
        expect(item.portals).toBeUndefined();
      }
    }
  });
});
