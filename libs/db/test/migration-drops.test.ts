import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// A release can still be running when a migration runs (see docs/deploy.md), so the old code must keep working against the
// new schema. Dropping a function, column, table or policy breaks that old code at once. This test fails the build on a new
// drop unless the migration says which release stopped using the object: "-- drop-approved: <release>".
// The shipped migrations that dropped objects were squashed into the baseline, which has no drop statements, so no file is
// exempt. Old databases are rebuilt, not upgraded, so a drop in a shipped file can no longer run against a live database.
const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const DROP = /\bDROP\s+(FUNCTION|COLUMN|TABLE|TYPE|POLICY|TRIGGER|VIEW|INDEX|CONSTRAINT)\b/i;
const APPROVAL = /^--\s*drop-approved:\s*\S+/m;

const withoutComments = (sql: string): string => sql.replace(/--.*$/gm, '');

describe('migration drops', () => {
  const files = readdirSync(DIR)
    .filter(f => f.endsWith('.sql'))
    .sort();

  it('a new drop names the release that stopped using the object', () => {
    const offenders = files.filter(f => {
      const sql = readFileSync(join(DIR, f), 'utf8');

      return DROP.test(withoutComments(sql)) && !APPROVAL.test(sql);
    });
    expect(
      offenders,
      `add "-- drop-approved: <release>" to ${offenders.join(', ')}, or expand instead of dropping`,
    ).toEqual([]);
  });
});
