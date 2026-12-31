import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// A release can still be running when a migration runs (see docs/deploy.md), so the old code must keep working against the
// new schema. Dropping a function, column, table or policy breaks that old code at once, and so does renaming a table or a
// column. This test fails the build on a new drop or rename unless the migration says which release stopped using the old
// object or name: "-- drop-approved: <release>".
// The shipped migrations that dropped objects were squashed into the baseline, which has no drop statements, so no file is
// exempt. Old databases are rebuilt, not upgraded, so a drop in a shipped file can no longer run against a live database.
const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const DROP = /\bDROP\s+(FUNCTION|COLUMN|TABLE|TYPE|POLICY|TRIGGER|VIEW|INDEX|CONSTRAINT)\b/i;
// ALTER TABLE or VIEW ... RENAME [TO | [COLUMN] name]. Renaming a constraint does not change what a query names.
const RENAME = /\bALTER\s+(TABLE|VIEW|MATERIALIZED\s+VIEW|FOREIGN\s+TABLE)\b[^;]*?\bRENAME\s+(?!CONSTRAINT\b)/i;
const APPROVAL = /^--\s*drop-approved:\s*\S+/m;

const withoutComments = (sql: string): string => sql.replace(/--.*$/gm, '');

const needsApproval = (sql: string): boolean => {
  const code = withoutComments(sql);

  return (DROP.test(code) || RENAME.test(code)) && !APPROVAL.test(sql);
};

describe('migration drops', () => {
  const files = readdirSync(DIR)
    .filter(f => f.endsWith('.sql'))
    .sort();

  it('a new drop or rename names the release that stopped using the object', () => {
    const offenders = files.filter(f => needsApproval(readFileSync(join(DIR, f), 'utf8')));
    expect(
      offenders,
      `add "-- drop-approved: <release>" to ${offenders.join(', ')}, or expand instead of dropping or renaming`,
    ).toEqual([]);
  });

  it.each([
    'ALTER TABLE teams RENAME TO crews;',
    'ALTER TABLE IF EXISTS ONLY public.teams RENAME TO crews;',
    'ALTER TABLE notes RENAME COLUMN team_id TO crew_id;',
    'ALTER TABLE notes RENAME team_id TO crew_id;',
    'alter table notes\n  rename column team_id to crew_id;',
    'ALTER VIEW team_list RENAME TO crew_list;',
  ])('refuses an unapproved rename: %s', sql => {
    expect(needsApproval(sql)).toBe(true);
    expect(needsApproval(`-- drop-approved: v9.9.9\n${sql}`)).toBe(false);
  });

  it.each([
    'ALTER TABLE notes RENAME CONSTRAINT notes_team_fkey TO notes_crew_fkey;',
    'ALTER INDEX notes_team_idx RENAME TO notes_crew_idx;',
    '-- ALTER TABLE teams RENAME TO crews;',
    "ALTER TABLE notes ADD COLUMN body text; SELECT 'rename';",
  ])('allows what renames no table or column: %s', sql => {
    expect(needsApproval(sql)).toBe(false);
  });
});
