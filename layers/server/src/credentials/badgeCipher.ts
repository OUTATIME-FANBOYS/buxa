import 'server-only';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { parseKeyring, singleKey, type Keyring } from '../shared/crypto/keyring';

/**
 * Encrypts badge and check-in link tokens at rest (AES-256-GCM). The keys are the environment secret BADGE_ENCRYPTION_KEY: 32
 * random bytes, base64 encoded, or versioned `version:key` entries while a key is being replaced (see keyring.ts). The first byte
 * of a stored ciphertext is the key version, and the context (kind, camp, subject) is authenticated, so a sealed value opens only
 * where it was made. It is read the first time a badge is sealed or opened, then kept for the life of the process. Nothing here runs at import
 * time, so the rest of the app starts and serves without the key. A missing or wrong-sized key is a BadgeKeyError on use only.
 */
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;

/** What is stored for one badge: the ciphertext, its random IV and the GCM auth tag. */
export interface SealedToken {
  ciphertext: Buffer;
  iv: Buffer;
  authTag: Buffer;
}

export interface BadgeCipher {
  seal(token: string, context: string): SealedToken;
  /** Throws BadgeOpenError when the value was changed, belongs elsewhere, or its key version is not configured. */
  open(sealed: SealedToken, context: string): string;
  /** The token sealed again with the current key, or null when it already is. */
  reseal(sealed: SealedToken, context: string): SealedToken | null;
}

/** What a sealed token is bound to. Each kind names the row it sits on: the badge's person, the camp, or the kiosk link's session. */
export const badgeContext = (orgId: string, personId: string): string => `badge|${orgId}|${personId}`.toLowerCase();
export const gateLinkContext = (orgId: string): string => `gate-link|${orgId}`.toLowerCase();
export const kioskLinkContext = (orgId: string, sessionId: string): string =>
  `kiosk-link|${orgId}|${sessionId}`.toLowerCase();

/** The key is missing or not 32 bytes. An operator fix, not something a person can do. */
export class BadgeKeyError extends Error {
  readonly kind = 'badge-key';
  constructor(message: string) {
    super(message);
    this.name = 'BadgeKeyError';
  }
}

/** A stored badge did not open: it was changed, or it was sealed with another key. */
export class BadgeOpenError extends Error {
  readonly kind = 'badge-open';
  constructor() {
    super('A stored badge could not be opened.');
    this.name = 'BadgeOpenError';
  }
}

/** True for a BadgeKeyError from any copy of this module (see isHttpError for why not `instanceof`). */
export const isBadgeKeyError = (error: unknown): error is BadgeKeyError =>
  error instanceof Error && 'kind' in error && error.kind === 'badge-key';

/** Decodes the key or keys from the environment and checks their size. Throws BadgeKeyError. */
export function parseBadgeKey(encoded: string | undefined): Keyring {
  return parseKeyring('BADGE_ENCRYPTION_KEY', encoded, message => new BadgeKeyError(message));
}

/** A cipher whose keys come from `loadKey`, called once, the first time they are needed. A failed load is retried next time. */
export function createBadgeCipher(loadKey: () => Keyring | Buffer): BadgeCipher {
  let ring: Keyring | null = null;
  const keys = (): Keyring => {
    if (!ring) {
      const loaded = loadKey();
      ring = Buffer.isBuffer(loaded) ? singleKey(loaded) : loaded;
    }

    return ring;
  };

  const seal = (token: string, context: string): SealedToken => {
    const { current, keys: all } = keys();
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, all.get(current)!, iv);
    cipher.setAAD(Buffer.from(context));
    const ciphertext = Buffer.concat([Buffer.from([current]), cipher.update(token, 'utf8'), cipher.final()]);

    return { ciphertext, iv, authTag: cipher.getAuthTag() };
  };

  const open = (sealed: SealedToken, context: string): string => {
    try {
      const key = keys().keys.get(sealed.ciphertext[0]);
      if (!key) {
        throw new BadgeOpenError();
      }
      const decipher = createDecipheriv(ALGORITHM, key, sealed.iv, { authTagLength: AUTH_TAG_BYTES });
      decipher.setAAD(Buffer.from(context));
      decipher.setAuthTag(sealed.authTag);

      return Buffer.concat([decipher.update(sealed.ciphertext.subarray(1)), decipher.final()]).toString('utf8');
    } catch (error) {
      if (isBadgeKeyError(error)) {
        throw error;
      }
      throw new BadgeOpenError();
    }
  };

  return {
    seal,
    open,
    reseal(sealed, context) {
      const token = open(sealed, context);

      return sealed.ciphertext[0] === keys().current ? null : seal(token, context);
    },
  };
}

/** The cipher the server uses: the key comes from BADGE_ENCRYPTION_KEY, read on first use. */
export const badgeCipher: BadgeCipher = createBadgeCipher(() => parseBadgeKey(process.env.BADGE_ENCRYPTION_KEY));
