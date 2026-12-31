import 'server-only';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { parseKeyring, type Keyring } from './keyring';

/*
 * Envelope encryption (AES-256-GCM) for uploaded documents and registration answers. Each value gets its own random data key,
 * which is stored beside it, wrapped by a versioned key from DATA_ENCRYPTION_KEY. The context (table, camp, row) is
 * authenticated with both, so a value opens only on the row it was sealed for.
 *
 * Layout: "BXE1" | key version (1) | wrap IV (12) | wrap tag (16) | wrapped data key (32) | IV (12) | tag (16) | ciphertext.
 * The database checks the marker and the length (migration 0013).
 */
const ALGORITHM = 'aes-256-gcm';
const MARKER = Buffer.from('BXE1');
const IV = 12;
const TAG = 16;
const KEY = 32;
const WRAPPED_AT = MARKER.length + 1;
const BODY_AT = WRAPPED_AT + IV + TAG + KEY;
export const ENVELOPE_OVERHEAD = BODY_AT + IV + TAG;

export class DataKeyError extends Error {
  readonly kind = 'data-key';
  constructor(message: string) {
    super(message);
    this.name = 'DataKeyError';
  }
}

export class DataOpenError extends Error {
  readonly kind = 'data-open';
  constructor() {
    super('A stored value could not be opened.');
    this.name = 'DataOpenError';
  }
}

export interface DataCipher {
  seal(plain: Uint8Array, context: string): Buffer;
  /** Throws DataOpenError for a changed value, another row's value, or a key version that is not configured. */
  open(sealed: Uint8Array, context: string): Buffer;
  /** The value with its data key wrapped by the current key, or null when it already is. */
  rewrap(sealed: Uint8Array, context: string): Buffer | null;
}

export const dataContext = (table: 'registrations' | 'registration_files', orgId: string, rowId: string): string =>
  `${table}|${orgId}|${rowId}`.toLowerCase();

function encrypt(key: Buffer, plain: Uint8Array, context: string): [iv: Buffer, tag: Buffer, data: Buffer] {
  const iv = randomBytes(IV);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  cipher.setAAD(Buffer.from(context));
  const data = Buffer.concat([cipher.update(plain), cipher.final()]);

  return [iv, cipher.getAuthTag(), data];
}

function decrypt(key: Buffer, iv: Buffer, tag: Buffer, data: Buffer, context: string): Buffer {
  const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG });
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(tag);

  return Buffer.concat([decipher.update(data), decipher.final()]);
}

export function createDataCipher(loadKeys: () => Keyring): DataCipher {
  let ring: Keyring | null = null;
  const keys = (): Keyring => (ring ??= loadKeys());

  const wrap = (dataKey: Buffer, context: string): Buffer => {
    const { current, keys: all } = keys();

    return Buffer.concat([MARKER, Buffer.from([current]), ...encrypt(all.get(current)!, dataKey, context)]);
  };

  const unwrap = (blob: Buffer, context: string): Buffer => {
    const key = keys().keys.get(blob[MARKER.length]);
    if (!key || blob.length < ENVELOPE_OVERHEAD || !blob.subarray(0, MARKER.length).equals(MARKER)) {
      throw new DataOpenError();
    }
    const iv = blob.subarray(WRAPPED_AT, WRAPPED_AT + IV);
    const tag = blob.subarray(WRAPPED_AT + IV, WRAPPED_AT + IV + TAG);
    try {
      return decrypt(key, iv, tag, blob.subarray(WRAPPED_AT + IV + TAG, BODY_AT), context);
    } catch {
      throw new DataOpenError();
    }
  };

  return {
    seal(plain, context) {
      const dataKey = randomBytes(KEY);

      return Buffer.concat([wrap(dataKey, context), ...encrypt(dataKey, plain, context)]);
    },
    open(sealed, context) {
      const blob = Buffer.from(sealed);
      const dataKey = unwrap(blob, context);
      const iv = blob.subarray(BODY_AT, BODY_AT + IV);
      const tag = blob.subarray(BODY_AT + IV, ENVELOPE_OVERHEAD);
      try {
        return decrypt(dataKey, iv, tag, blob.subarray(ENVELOPE_OVERHEAD), context);
      } catch {
        throw new DataOpenError();
      }
    },
    rewrap(sealed, context) {
      const blob = Buffer.from(sealed);
      const dataKey = unwrap(blob, context);

      return blob[MARKER.length] === keys().current
        ? null
        : Buffer.concat([wrap(dataKey, context), blob.subarray(BODY_AT)]);
    },
  };
}

/** The server's cipher: the keys come from DATA_ENCRYPTION_KEY, read on first use. Without it nothing is stored or read. */
export const dataCipher: DataCipher = createDataCipher(() =>
  parseKeyring('DATA_ENCRYPTION_KEY', process.env.DATA_ENCRYPTION_KEY, message => new DataKeyError(message)),
);
