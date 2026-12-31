import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Migration 0004 gave class days and projects one name each. The old names must not come back, in a later migration or in
// the code that writes SQL. Migrations up to 0004 keep them, because that is where they were made and renamed.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

// Tests that build the schema as it was before the rename, and this file, which lists the names.
const EXEMPT = new Set(['libs/db/test/camp-first-keys.pg.test.ts', 'libs/db/test/retired-names.test.ts']);

const RETIRED =
  /\b(class_meetings|class_meeting_id|meeting_id|session_instructors|meeting_participants|meeting_attendance|board_id|board_columns|board_activity)\b/;
// "boards" is also an ordinary word, so only its use as a table name counts. The keywords are upper case, as SQL is written
// here, so that prose such as "copy tasks from boards" passes.
const BOARDS_TABLE =
  /\b(FROM|JOIN|INTO|UPDATE|TABLE|REFERENCES|ON)\s+((IF\s+(NOT\s+)?EXISTS|ONLY)\s+)*(public\.)?boards\b/;

const usesRetiredName = (text: string): boolean => RETIRED.test(text) || BOARDS_TABLE.test(text);

const inScope = (file: string): boolean => {
  const migration = /^libs\/db\/migrations\/(\d+)_.*\.sql$/.exec(file);
  if (migration) {
    return Number(migration[1]) > 4;
  }

  return /^(apps|layers|libs|scripts)\/.*\.(ts|tsx|js|mjs|sql)$/.test(file) && !EXEMPT.has(file);
};

describe('retired database names', () => {
  it('do not appear in migrations after 0004 or in app code', () => {
    // Tracked and new files, leaving out what git ignores (installed packages and build output).
    const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    })
      .split('\n')
      .filter(f => inScope(f) && existsSync(join(ROOT, f)));
    expect(files.length).toBeGreaterThan(100);

    const offenders = files.flatMap(f =>
      readFileSync(join(ROOT, f), 'utf8')
        .split('\n')
        .flatMap((line, i) => (usesRetiredName(line) ? [`${f}:${i + 1}`] : [])),
    );
    expect(offenders, 'use the names from migration 0004 (docs/BRD.md section 10)').toEqual([]);
  });

  it.each([
    'SELECT 1 FROM class_meetings',
    'WHERE meeting_id = $1',
    'DELETE FROM public.boards WHERE id = $1',
    'ALTER TABLE IF EXISTS boards ADD COLUMN x int',
  ])('are recognised: %s', sql => {
    expect(usesRetiredName(sql)).toBe(true);
  });

  it.each(['SELECT 1 FROM class_days WHERE class_day_id = $1', 'Copy tasks from boards', 'const boards = [];'])(
    'do not catch current names or plain words: %s',
    text => {
      expect(usesRetiredName(text)).toBe(false);
    },
  );
});
