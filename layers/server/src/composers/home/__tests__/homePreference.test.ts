import { describe, expect, it } from 'vitest';
import { parseHome } from '../homePreference';

describe('parseHome', () => {
  it('accepts each real portal', () => {
    for (const home of ['camp', 'teacher', 'volunteer', 'family'] as const) {
      expect(parseHome(home)).toBe(home);
    }
  });

  it('ignores anything else, so a stale or tampered cookie is not trusted', () => {
    for (const value of [undefined, '', 'admin', 'CAMP', '__proto__', 'camp ']) {
      expect(parseHome(value)).toBeNull();
    }
  });
});
