import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const at = (path: string) => new URL(`../${path}`, import.meta.url);
const read = (path: string) => readFileSync(at(path), 'utf8');
const workflows = readdirSync(at('.github/workflows')).map(file => `.github/workflows/${file}`);

describe('repository guards', () => {
  it('states how to report a problem, who reviews sensitive paths, and what is updated', () => {
    expect(read('SECURITY.md')).toContain('Report a vulnerability');
    expect(read('.github/CODEOWNERS')).toMatch(/^\/libs\/db\/\s+@\S+/m);
    expect(read('.github/dependabot.yml')).toContain('/apps/site');
    expect(read('.github/workflows/ci.yml')).toContain('npm audit');
  });

  it('every workflow declares its token permissions', () => {
    for (const file of workflows) {
      expect(read(file), file).toMatch(/^permissions:/m);
    }
  });

  it('every action is pinned to a commit', () => {
    for (const file of [...workflows, '.github/actions/setup-cached-node/action.yml']) {
      for (const [, used] of read(file).matchAll(/uses: (\S+)/g)) {
        expect(used, file).toMatch(/^\.\/|@[0-9a-f]{40}$/);
      }
    }
  });

  it('only the step that applies migrations is given the migration login', () => {
    const uses = read('.github/workflows/ci.yml').match(/MIGRATION_DATABASE_URL: \$\{\{ secrets/g);
    expect(uses).toHaveLength(1);
  });
});
