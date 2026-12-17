import { describe, expect, it } from 'vitest';
import { instructorPortalOn, isInstructorPortalOn } from './features';

describe('instructor portal flag', () => {
  it('is on only when the value is exactly "on"', () => {
    expect(isInstructorPortalOn('on')).toBe(true);
    expect(isInstructorPortalOn(undefined)).toBe(false);
    expect(isInstructorPortalOn('')).toBe(false);
    expect(isInstructorPortalOn('off')).toBe(false);
    expect(isInstructorPortalOn('1')).toBe(false);
    expect(isInstructorPortalOn('ON')).toBe(false);
  });

  it('is off by default when the environment does not set it', () => {
    const before = process.env.BUXA_INSTRUCTOR_PORTAL;
    delete process.env.BUXA_INSTRUCTOR_PORTAL;
    try {
      expect(instructorPortalOn()).toBe(false);
    } finally {
      if (before !== undefined) {
        process.env.BUXA_INSTRUCTOR_PORTAL = before;
      }
    }
  });
});
