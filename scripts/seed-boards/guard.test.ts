import { describe, expect, it } from 'vitest';
import { checkSeedTarget, isDevelopmentUrl } from './guard';
import { parseArgs } from '../seed-boards';

const LOCAL = 'postgres://postgres:secret@127.0.0.1:55441/buxa_test';
const REMOTE = 'postgres://owner:secret@db.example-camp-host.test:5432/buxa';

describe('seed target guard', () => {
  it('allows a loopback database when not in production', () => {
    expect(checkSeedTarget({ app: LOCAL, migration: LOCAL }, {}, false)).toEqual({ ok: true, reason: '' });
  });

  it('refuses a database that is not on this machine, and never prints its URL', () => {
    const check = checkSeedTarget({ app: REMOTE, migration: LOCAL }, {}, false);
    expect(check.ok).toBe(false);
    expect(check.reason).toMatch(/not on this machine/);
    expect(check.reason).not.toContain('secret');
    expect(check.reason).not.toContain('example-camp-host');
  });

  it('refuses when the migration login points at a remote host, even if the app login is local', () => {
    expect(checkSeedTarget({ app: LOCAL, migration: REMOTE }, {}, false).ok).toBe(false);
  });

  it('refuses a remote database reached through a host query parameter', () => {
    const sneaky = `postgres://postgres:secret@127.0.0.1:55441/buxa_test?host=db.example-camp-host.test`;
    expect(isDevelopmentUrl(sneaky)).toBe(false);
    expect(checkSeedTarget({ app: sneaky, migration: sneaky }, {}, false).ok).toBe(false);
  });

  it('refuses in production even on localhost', () => {
    const check = checkSeedTarget({ app: LOCAL, migration: LOCAL }, { NODE_ENV: 'production' }, false);
    expect(check.ok).toBe(false);
    expect(check.reason).toMatch(/production/);
  });

  it('runs against a non-development database only when the flag is passed', () => {
    expect(checkSeedTarget({ app: REMOTE, migration: REMOTE }, {}, true).ok).toBe(true);
    expect(checkSeedTarget({ app: REMOTE, migration: REMOTE }, { NODE_ENV: 'production' }, true).ok).toBe(true);
  });

  it('refuses when either URL is missing', () => {
    expect(checkSeedTarget({ app: undefined, migration: LOCAL }, {}, true).ok).toBe(false);
    expect(checkSeedTarget({ app: LOCAL, migration: undefined }, {}, true).ok).toBe(false);
  });
});

describe('seed command options', () => {
  it('reads the reset, dry-run and non-development flags', () => {
    expect(parseArgs(['--reset', '--dry-run', '--allow-non-development'])).toEqual({
      reset: true,
      dryRun: true,
      yes: false,
      allowNonDevelopment: true,
    });
  });

  it('reads --camp and --owner values', () => {
    expect(parseArgs(['--camp=birchwood', '--owner=a@example.test'])).toMatchObject({
      campSlug: 'birchwood',
      ownerEmail: 'a@example.test',
      reset: false,
    });
  });

  it('refuses an unknown flag and a dry run that is not a reset', () => {
    expect(() => parseArgs(['--nope'])).toThrow(/Unknown/);
    expect(() => parseArgs(['--dry-run'])).toThrow(/only for --reset/);
  });
});
