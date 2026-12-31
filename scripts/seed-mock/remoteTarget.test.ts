import { describe, expect, it } from 'vitest';
import { hostConfirmed, remoteHost, remotePoolConfig } from './remoteTarget';

describe('remoteHost', () => {
  it('returns the host of a remote database and never the password', () => {
    expect(remoteHost('postgres://u:secret@db.staging-ref.supabase.co:5432/postgres?sslmode=require')).toBe(
      'db.staging-ref.supabase.co',
    );
  });

  it('refuses a missing URL', () => {
    expect(() => remoteHost(undefined)).toThrow(/SEED_REMOTE_DATABASE_URL is not set/);
  });

  it('refuses a URL on this machine', () => {
    expect(() => remoteHost('postgres://u:p@localhost:5432/buxa')).toThrow(/points at this machine/);
    expect(() => remoteHost('postgres://u:p@127.0.0.1:5432/buxa')).toThrow(/points at this machine/);
  });

  it('refuses a host override, even when the visible host is remote', () => {
    expect(() => remoteHost('postgres://u:p@db.example.supabase.co/buxa?host=/var/run/postgresql')).toThrow(
      /"host" parameter/,
    );
  });
});

describe('hostConfirmed', () => {
  it('accepts only the exact host, ignoring surrounding spaces', () => {
    expect(hostConfirmed('db.staging.supabase.co\n', 'db.staging.supabase.co')).toBe(true);
    expect(hostConfirmed('db.staging.supabase.co.evil.com', 'db.staging.supabase.co')).toBe(false);
    expect(hostConfirmed('', 'db.staging.supabase.co')).toBe(false);
  });
});

describe('remotePoolConfig', () => {
  it('keeps certificate-checked TLS whatever the URL asks for', () => {
    const config = remotePoolConfig('postgres://u:p@db.example.test:5432/x?sslmode=disable&ssl=false&sslrootcert=x');
    expect(config.ssl).toMatchObject({ rejectUnauthorized: true });
    expect(config.connectionString).not.toMatch(/ssl/);
  });
});
