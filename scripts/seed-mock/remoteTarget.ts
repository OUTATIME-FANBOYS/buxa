import { poolConfigFor } from '@buxa/db';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Reads the remote database URL and returns its host, the text the operator must type to confirm the target. Refuses a URL that
 * points at this machine (use the local seed for that) and a URL that carries a `host` override, which the Postgres driver would
 * use in place of the visible host. The URL itself is never returned or printed.
 */
export function remoteHost(url: string | undefined): string {
  if (!url) {
    throw new Error(
      'SEED_REMOTE_DATABASE_URL is not set. Put the remote (staging) database URL in apps/web/.env.local.',
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('SEED_REMOTE_DATABASE_URL is not a valid URL.');
  }
  if (parsed.searchParams.has('host')) {
    throw new Error(
      'Refusing: SEED_REMOTE_DATABASE_URL has a "host" parameter, which would override the host it connects to.',
    );
  }
  if (parsed.hostname === '' || LOCAL_HOSTS.has(parsed.hostname)) {
    throw new Error('SEED_REMOTE_DATABASE_URL points at this machine. Use `npm run seed:mock` for the local database.');
  }

  return parsed.hostname;
}

/** True only when the typed text is exactly the host. */
export function hostConfirmed(typed: string, host: string): boolean {
  return typed.trim() === host;
}

/**
 * The pool settings for the remote database: TLS with certificate checks, which nothing in the URL can change. `ca` replaces the
 * Supabase root certificate when given.
 */
export function remotePoolConfig(url: string, ca?: string) {
  const config = poolConfigFor(url, { max: 2 });

  return { ...config, ssl: ca ? { ca, rejectUnauthorized: true } : config.ssl };
}
