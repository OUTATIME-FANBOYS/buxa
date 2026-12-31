import { describe, expect, it } from 'vitest';
import { createDataCipher, dataContext, DataKeyError, DataOpenError, ENVELOPE_OVERHEAD } from '../envelope';
import { parseKeyring } from '../keyring';

// Fixed test keys, never real ones.
const OLD = Buffer.alloc(32, 1).toString('base64');
const NEW = Buffer.alloc(32, 2).toString('base64');
const cipherWith = (value: string | undefined) =>
  createDataCipher(() => parseKeyring('DATA_ENCRYPTION_KEY', value, m => new DataKeyError(m)));
const PLAIN = Buffer.from('synthetic peanut allergy');
const AT = dataContext('registrations', 'camp', 'row');

describe('envelope encryption', () => {
  it('seals with a fresh data key each time, and opens to the same bytes', () => {
    const cipher = cipherWith(OLD);
    const sealed = cipher.seal(PLAIN, AT);
    expect(sealed).toHaveLength(PLAIN.length + ENVELOPE_OVERHEAD);
    expect(sealed.includes(PLAIN)).toBe(false);
    expect(cipher.seal(PLAIN, AT).equals(sealed)).toBe(false);
    expect(cipher.open(sealed, AT)).toEqual(PLAIN);
  });

  it('opens only on the camp and row it was sealed for, and not once changed', () => {
    const cipher = cipherWith(OLD);
    const sealed = cipher.seal(PLAIN, AT);
    expect(() => cipher.open(sealed, dataContext('registrations', 'camp', 'other'))).toThrow(DataOpenError);
    expect(() => cipher.open(sealed, dataContext('registrations', 'other', 'row'))).toThrow(DataOpenError);
    const changed = Buffer.from(sealed);
    changed[changed.length - 1] ^= 1;
    expect(() => cipher.open(changed, AT)).toThrow(DataOpenError);
  });

  it('rewraps onto a new key, after which the old one is not needed', () => {
    const sealed = cipherWith(OLD).seal(PLAIN, AT);
    const both = cipherWith(`2:${NEW},1:${OLD}`);
    const moved = both.rewrap(sealed, AT)!;
    expect(cipherWith(`2:${NEW}`).open(moved, AT)).toEqual(PLAIN);
    expect(both.rewrap(moved, AT)).toBeNull();
    expect(() => cipherWith(`2:${NEW}`).open(sealed, AT)).toThrow(DataOpenError);
  });

  it('refuses to work without a well-formed key, and never names its value', () => {
    for (const value of [undefined, 'c2hvcnQ=', `0:${OLD}`, `1:${OLD},1:${NEW}`]) {
      expect(() => cipherWith(value).seal(PLAIN, AT)).toThrow(DataKeyError);
    }
    expect(() => cipherWith(`1:${OLD},1:${NEW}`).seal(PLAIN, AT)).not.toThrow(new RegExp(OLD));
  });
});
