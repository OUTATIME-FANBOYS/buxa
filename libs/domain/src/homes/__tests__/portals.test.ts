import { describe, expect, it } from 'vitest';
import { HOME_NAME, portalsOf } from '../portals';

describe('portalsOf', () => {
  it('gives a parent only the family portal', () => {
    expect(portalsOf('viewer', ['guardian'])).toEqual(['family']);
  });
  it('lets a parent who teaches switch between instructor and family', () => {
    expect(portalsOf('viewer', ['guardian', 'instructor'])).toEqual(['teacher', 'family']);
  });
  it('lets a parent who organizes switch between camp and family', () => {
    expect(portalsOf('owner', ['guardian', 'organizer'])).toEqual(['camp', 'family']);
  });
  it('gives an admin the camp portal alone', () => {
    expect(portalsOf('admin', [])).toEqual(['camp']);
  });
  it('names each portal once, for Team access and the profile menu', () => {
    expect(HOME_NAME).toEqual({ family: 'Family', teacher: 'Instructor', camp: 'Camp', volunteer: 'Participant' });
  });
});
