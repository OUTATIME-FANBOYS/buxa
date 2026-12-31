/**
 * Moves every encrypted value onto the newest key version of DATA_ENCRYPTION_KEY and BADGE_ENCRYPTION_KEY, so the previous key can
 * be removed. Run with `npm run keys:rotate` with MIGRATION_DATABASE_URL and both variables set. See docs/deploy.md.
 * Never prints a key or a database URL.
 */
import pg from 'pg';
import { poolConfigFor } from '@buxa/db';
import { badgeCipher } from '@buxa/server/credentials/badgeCipher';
import { dataCipher } from '@buxa/server/shared/crypto/envelope';
import { rotateKeys } from '@buxa/server/shared/crypto/rotateKeys';

const url = process.env.MIGRATION_DATABASE_URL;
if (!url) {
  throw new Error('Set MIGRATION_DATABASE_URL: the runtime login cannot reach every camp.');
}
const pool = new pg.Pool(poolConfigFor(url, { max: 1 }));
try {
  const done = await rotateKeys(pool, { data: dataCipher, badge: badgeCipher });
  console.log(`Rotated: ${done.registrations} registrations, ${done.documents} documents, ${done.tokens} tokens.`);
} finally {
  await pool.end();
}
