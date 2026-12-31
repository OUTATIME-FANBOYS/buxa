import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyMigrations, migrationModeFor } from '../scripts/vercel-build';

describe('vercel-build script (scripts/vercel-build.ts)', () => {
  const origEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.VERCEL_ENV;
    delete process.env.VERCEL_GIT_COMMIT_REF;
    delete process.env.DATABASE_URL;
    delete process.env.MIGRATION_DATABASE_URL;
    delete process.env.MIGRATIONS_IN_CI;
  });

  afterEach(() => {
    process.env = { ...origEnv };
  });

  it('skips migrations on a pull-request preview', async () => {
    process.env.VERCEL_ENV = 'preview';
    const result = await applyMigrations();
    expect(result).toEqual([]);
  });

  it('throws an error if VERCEL_ENV is production but no migration URL is provided', async () => {
    process.env.VERCEL_ENV = 'production';
    await expect(applyMigrations()).rejects.toThrow('MIGRATION_DATABASE_URL is not set');
  });

  it('builds production without the migration login when CI applies the migrations', async () => {
    process.env.VERCEL_ENV = 'production';
    process.env.MIGRATIONS_IN_CI = '1';
    await expect(applyMigrations()).resolves.toEqual([]);
  });

  it('never uses the runtime DATABASE_URL to migrate', async () => {
    process.env.VERCEL_ENV = 'production';
    process.env.DATABASE_URL = 'postgres://app:generated@127.0.0.1:1/db';
    await expect(applyMigrations()).rejects.toThrow('MIGRATION_DATABASE_URL is not set');
  });

  it('migrates production and the staging branch only', () => {
    expect(migrationModeFor('production', 'main')).toBe('required');
    expect(migrationModeFor('preview', 'develop')).toBe('when-configured');
    expect(migrationModeFor('preview', 'v0.6/feat/x')).toBe('skip');
    expect(migrationModeFor('preview', undefined)).toBe('skip');
    expect(migrationModeFor('development', 'develop')).toBe('skip');
  });

  it('on the staging branch without a credential, warns and applies nothing instead of failing the build', async () => {
    process.env.VERCEL_ENV = 'preview';
    process.env.VERCEL_GIT_COMMIT_REF = 'develop';
    await expect(applyMigrations()).resolves.toEqual([]);
  });

  it('on the staging branch never falls back to the runtime DATABASE_URL', async () => {
    process.env.VERCEL_ENV = 'preview';
    process.env.VERCEL_GIT_COMMIT_REF = 'develop';
    process.env.DATABASE_URL = 'postgres://app:generated@127.0.0.1:1/db';
    await expect(applyMigrations()).resolves.toEqual([]);
  });
});
