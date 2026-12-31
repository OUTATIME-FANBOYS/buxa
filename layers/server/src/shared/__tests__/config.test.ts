import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config';

const ok = { DATABASE_URL: 'postgres://x/y', NEXT_PUBLIC_SUPABASE_URL: 'https://a.supabase.co' };

describe('server config', () => {
  it('applies defaults and reads the shared public Supabase values', () => {
    expect(loadConfig(ok)).toEqual({
      env: 'development',
      databaseUrl: 'postgres://x/y',
      supabaseUrl: 'https://a.supabase.co',
      supabasePublishableKey: undefined,
      dbPoolMax: 10,
      logLevel: 'info',
      devOutboxEnabled: false,
      assistantChildData: false,
      assistantFakeModel: false,
      remindersEnabled: false,
      parentPortal: false,
      requireMfa: false,
    });
  });
  it('keeps session reminders off unless REMINDERS_ENABLED is 1', () => {
    expect(loadConfig(ok).remindersEnabled).toBe(false);
    expect(loadConfig({ ...ok, REMINDERS_ENABLED: '0' }).remindersEnabled).toBe(false);
    expect(loadConfig({ ...ok, REMINDERS_ENABLED: '1' }).remindersEnabled).toBe(true);
    expect(() => loadConfig({ ...ok, REMINDERS_ENABLED: 'true' })).toThrow(/REMINDERS_ENABLED/);
  });
  it('keeps the parent portal off unless PARENT_PORTAL is 1', () => {
    expect(loadConfig(ok).parentPortal).toBe(false);
    expect(loadConfig({ ...ok, PARENT_PORTAL: '0' }).parentPortal).toBe(false);
    expect(loadConfig({ ...ok, PARENT_PORTAL: '1' }).parentPortal).toBe(true);
    expect(() => loadConfig({ ...ok, PARENT_PORTAL: 'yes' })).toThrow(/PARENT_PORTAL/);
  });
  it('keeps assistant child data off unless ASSISTANT_CHILD_DATA is 1', () => {
    expect(loadConfig(ok).assistantChildData).toBe(false);
    expect(loadConfig({ ...ok, ASSISTANT_CHILD_DATA: '0' }).assistantChildData).toBe(false);
    expect(loadConfig({ ...ok, ASSISTANT_CHILD_DATA: '1' }).assistantChildData).toBe(true);
    expect(() => loadConfig({ ...ok, ASSISTANT_CHILD_DATA: 'yes' })).toThrow(/ASSISTANT_CHILD_DATA/);
  });
  it('reads the assistant cursor key only when it is long enough to sign with', () => {
    expect(loadConfig(ok).assistantCursorKey).toBeUndefined();
    const key = 'x'.repeat(32);
    expect(loadConfig({ ...ok, ASSISTANT_CURSOR_KEY: key }).assistantCursorKey).toBe(key);
    expect(() => loadConfig({ ...ok, ASSISTANT_CURSOR_KEY: 'short' })).toThrow(/ASSISTANT_CURSOR_KEY/);
  });
  it('ignores ENABLE_DEV_OUTBOX in production', () => {
    const production = { ...ok, NODE_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: 'https://x.example.test' };
    expect(loadConfig({ ...production, ENABLE_DEV_OUTBOX: '1' }).devOutboxEnabled).toBe(false);
  });

  it('turns the dev outbox on only for ENABLE_DEV_OUTBOX=1', () => {
    expect(loadConfig({ ...ok, ENABLE_DEV_OUTBOX: '1' }).devOutboxEnabled).toBe(true);
    expect(loadConfig({ ...ok, ENABLE_DEV_OUTBOX: '0' }).devOutboxEnabled).toBe(false);
  });
  it('requires DATABASE_URL, with a message that says where to look', () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL: is required \(see apps\/web\/\.env\.example\)/);
  });
  it('requires the Supabase address in production only', () => {
    expect(() => loadConfig({ DATABASE_URL: 'postgres://x/y', NODE_ENV: 'production' })).toThrow(
      /NEXT_PUBLIC_SUPABASE_URL: is required/,
    );
    expect(loadConfig({ DATABASE_URL: 'postgres://x/y', NODE_ENV: 'test' }).supabaseUrl).toBeUndefined();
  });
  it('lists every problem and never echoes a secret', () => {
    let message = '';
    try {
      loadConfig({ DB_POOL_MAX: '999', DATABASE_URL: 'mysql://user:hunter2@h/db' });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toMatch(/DB_POOL_MAX/);
    expect(message).toMatch(/DATABASE_URL/);
    expect(message).not.toContain('hunter2');
  });
  it('bounds the pool size and the log level', () => {
    expect(loadConfig({ ...ok, DB_POOL_MAX: '5' }).dbPoolMax).toBe(5);
    expect(() => loadConfig({ ...ok, LOG_LEVEL: 'loud' })).toThrow(/LOG_LEVEL/);
  });
});

// The migration login is for the migrate command only. The web runtime must never read it, and must never fall back to it.
describe('web runtime config and the migration login', () => {
  const migrationOnly = { MIGRATION_DATABASE_URL: 'postgres://migrator:generated@h/db' };

  it('fails when the migration URL is the only database URL set', () => {
    expect(() => loadConfig(migrationOnly)).toThrow(/DATABASE_URL: is required for the web app/);
    expect(() => loadConfig(migrationOnly)).toThrow(/never used by the web app/);
  });

  it('fails in production too, and never uses the migration URL as the runtime URL', () => {
    expect(() => loadConfig({ ...migrationOnly, NODE_ENV: 'production' })).toThrow(/DATABASE_URL/);
  });

  it('ignores the migration URL when the runtime URL is set, and never returns it', () => {
    const config = loadConfig({ ...ok, ...migrationOnly });
    expect(config.databaseUrl).toBe('postgres://x/y');
    expect(JSON.stringify(config)).not.toContain('generated');
  });
});
