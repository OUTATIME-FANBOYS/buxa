/**
 * Versioned encryption keys from one environment variable, so a new key and the one it replaces work side by side. The value is
 * one base64 key (version 1), or a list of `version:key` entries separated by commas. New values are sealed with the highest
 * version; every listed version still opens what it sealed. Each key is 32 random bytes.
 */
const KEY_BYTES = 32;

export interface Keyring {
  current: number;
  keys: ReadonlyMap<number, Buffer>;
}

export const singleKey = (key: Buffer): Keyring => ({ current: 1, keys: new Map([[1, key]]) });

/** Reads the variable's value. `fail` builds the caller's error; the message names the variable and never the value. */
export function parseKeyring(name: string, encoded: string | undefined, fail: (message: string) => Error): Keyring {
  if (!encoded) {
    throw fail(`${name} is not set. Set it to 32 random bytes, base64 encoded.`);
  }
  const keys = new Map<number, Buffer>();
  for (const entry of encoded.split(',')) {
    const [first, second] = entry.trim().split(':');
    const version = second === undefined ? 1 : Number(first);
    const key = Buffer.from(second ?? first, 'base64');
    if (!Number.isInteger(version) || version < 1 || version > 255 || keys.has(version)) {
      throw fail(`${name} has a bad or repeated key version. Versions are 1 to 255.`);
    }
    if (key.length !== KEY_BYTES) {
      throw fail(`${name}: each key must decode to exactly 32 bytes (base64 of 32 random bytes).`);
    }
    keys.set(version, key);
  }

  return { current: Math.max(...keys.keys()), keys };
}
