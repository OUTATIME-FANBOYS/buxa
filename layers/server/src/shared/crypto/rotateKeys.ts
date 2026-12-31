import type { Pool, PoolClient } from 'pg';
import {
  badgeContext,
  gateLinkContext,
  kioskLinkContext,
  type BadgeCipher,
  type SealedToken,
} from '../../credentials/badgeCipher';
import { dataContext, type DataCipher } from './envelope';

/*
 * Moves every stored value onto the current key version, so the previous key can be removed from the environment. Run with the
 * migration login, which reads every camp. Documents and answers only have their data key wrapped again; tokens are sealed again.
 * Each row is written only if it still holds the value that was read, so the job can run beside the app and be run again.
 */
export interface Rotated {
  registrations: number;
  documents: number;
  tokens: number;
}

type Db = Pool | PoolClient;

async function rewrapColumn(
  db: Db,
  cipher: DataCipher,
  table: 'registrations' | 'registration_files',
  column: 'answers_sealed' | 'bytes',
): Promise<number> {
  const { rows } = await db.query<{ id: string; org_id: string }>(
    `SELECT id, org_id FROM ${table} WHERE substring(${column} FROM 1 FOR 4) = 'BXE1'::bytea`,
  );
  let changed = 0;
  // One value at a time: a camp's documents together may not fit in memory.
  for (const row of rows) {
    const read = await db.query<{ value: Buffer }>(`SELECT ${column} AS value FROM ${table} WHERE id = $1`, [row.id]);
    const value = read.rows[0]?.value;
    const next = value && cipher.rewrap(value, dataContext(table, row.org_id, row.id));
    if (next) {
      const written = await db.query(`UPDATE ${table} SET ${column} = $2 WHERE id = $1 AND ${column} = $3`, [
        row.id,
        next,
        value,
      ]);
      changed += written.rowCount ?? 0;
    }
  }

  return changed;
}

/** Each table of sealed tokens, with the key of a row and what its token is bound to. */
const TOKEN_TABLES = [
  {
    table: 'credentials',
    key: 'id',
    subject: 'person_id',
    context: (org: string, subject: string) => badgeContext(org, subject),
  },
  { table: 'camp_gates', key: 'org_id', subject: 'org_id', context: (org: string) => gateLinkContext(org) },
  {
    table: 'kiosk_links',
    key: 'id',
    subject: 'session_id',
    context: (org: string, subject: string) => kioskLinkContext(org, subject),
  },
] as const;

async function resealTokens(db: Db, cipher: BadgeCipher): Promise<number> {
  let changed = 0;
  for (const { table, key, subject, context } of TOKEN_TABLES) {
    const { rows } = await db.query<{
      key: string;
      org_id: string;
      subject: string;
      token_ciphertext: Buffer;
      token_iv: Buffer;
      token_auth_tag: Buffer;
    }>(
      `SELECT ${key} AS key, org_id, ${subject} AS subject, token_ciphertext, token_iv, token_auth_tag
         FROM ${table} WHERE token_ciphertext IS NOT NULL`,
    );
    for (const row of rows) {
      const sealed: SealedToken = { ciphertext: row.token_ciphertext, iv: row.token_iv, authTag: row.token_auth_tag };
      const next = cipher.reseal(sealed, context(row.org_id, row.subject));
      if (next) {
        const written = await db.query(
          `UPDATE ${table} SET token_ciphertext = $2, token_iv = $3, token_auth_tag = $4
            WHERE ${key} = $1 AND token_ciphertext = $5`,
          [row.key, next.ciphertext, next.iv, next.authTag, sealed.ciphertext],
        );
        changed += written.rowCount ?? 0;
      }
    }
  }

  return changed;
}

export async function rotateKeys(db: Db, ciphers: { data: DataCipher; badge: BadgeCipher }): Promise<Rotated> {
  return {
    registrations: await rewrapColumn(db, ciphers.data, 'registrations', 'answers_sealed'),
    documents: await rewrapColumn(db, ciphers.data, 'registration_files', 'bytes'),
    tokens: await resealTokens(db, ciphers.badge),
  };
}
