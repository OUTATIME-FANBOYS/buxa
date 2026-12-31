import { describe, expect, it } from 'vitest';
import { HOME_NAME, portalsOf } from '../portals';

describe('portalsOf', () => {
  it('gives a parent only the family portal', () => {
    expect(portalsOf('viewer', ['guardian'], true)).toEqual(['family']);
  });
  it('lets a parent who teaches switch between instructor and family', () => {
    expect(portalsOf('viewer', ['guardian', 'instructor'], true)).toEqual(['teacher', 'family']);
  });
  it('lets a parent who is an admin switch between camp and family', () => {
    expect(portalsOf('admin', ['guardian', 'admin_staff'], true)).toEqual(['camp', 'family']);
  });
  it('gives an admin the camp portal alone', () => {
    expect(portalsOf('admin', [], false)).toEqual(['camp']);
  });
  it('does not list family for the role alone: the portal has its own rule', () => {
    expect(portalsOf('viewer', ['guardian'], false)).toEqual([]);
  });
  it('names each portal once, for Team access and the profile menu', () => {
    expect(HOME_NAME).toEqual({ family: 'Family', teacher: 'Instructor', camp: 'Camp', volunteer: 'Participant' });
  });
});
