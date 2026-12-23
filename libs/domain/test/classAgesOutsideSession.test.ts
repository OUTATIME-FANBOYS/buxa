import { describe, expect, it } from 'vitest';
import { classAgesOutsideSession } from '../src/classes/ageRange';

const session = { ageMin: 4, ageMax: 8 };

describe('classAgesOutsideSession', () => {
  it('accepts a class inside the session ages, edges included', () => {
    expect(classAgesOutsideSession({ minAge: 4, maxAge: 8 }, session)).toBeNull();
    expect(classAgesOutsideSession({ minAge: 5, maxAge: 7 }, session)).toBeNull();
  });

  it('refuses a class that reaches below or above, naming both ranges', () => {
    const message = classAgesOutsideSession({ minAge: 3, maxAge: 9 }, session);
    expect(message).toContain('3 to 9');
    expect(message).toContain('4 to 8');
    expect(classAgesOutsideSession({ minAge: 3, maxAge: 8 }, session)).not.toBeNull();
    expect(classAgesOutsideSession({ minAge: 4, maxAge: 9 }, session)).not.toBeNull();
  });

  it('takes any class when the session has no age range', () => {
    expect(classAgesOutsideSession({ minAge: 3, maxAge: 20 }, { ageMin: null, ageMax: null })).toBeNull();
    expect(classAgesOutsideSession({ minAge: 3, maxAge: 20 }, { ageMin: 4, ageMax: null })).toBeNull();
  });
});
