import { describe, expect, it } from 'vitest';
import { familyGaps } from '../familyAccess';

describe('familyGaps', () => {
  it('is empty only with a sign-in, the guardian mark and a child', () => {
    expect(familyGaps({ signIn: true, guardianMark: true, child: true })).toEqual([]);
  });
  it('names each thing that is missing', () => {
    expect(familyGaps({ signIn: false, guardianMark: true, child: true })).toEqual(['sign-in']);
    expect(familyGaps({ signIn: true, guardianMark: true, child: false })).toEqual(['child']);
    expect(familyGaps({ signIn: false, guardianMark: false, child: false })).toEqual(['sign-in', 'guardian-mark']);
  });
});
