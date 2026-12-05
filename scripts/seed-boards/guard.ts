/**
 * Decides whether the staff-board seed and reset may touch a database. A development database is one on this machine (localhost or a
 * loopback address) and the process is not running as production. Anything else is refused, unless the operator passes
 * --allow-non-development, which the CLI reads and passes here. The check looks at every URL the script will use, and at a `host`
 * query parameter (the Postgres driver lets it override the host), so a remote database cannot be reached by either route.
 */
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export interface TargetCheck {
  ok: boolean;
  /** Why the target was refused. Empty when it is allowed. Never includes the URL or its password. */
  reason: string;
}

export function isDevelopmentUrl(url: string | undefined): boolean {
  if (!url) {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const overridden = parsed.searchParams.get('host');
  const hosts = [parsed.hostname, ...(overridden === null ? [] : [overridden])];

  return hosts.every(host => LOOPBACK.has(host));
}

/** Checks the URLs the seed or the reset will use. `allowNonDevelopment` is the --allow-non-development flag. */
export function checkSeedTarget(
  urls: { app: string | undefined; migration: string | undefined },
  env: { NODE_ENV?: string },
  allowNonDevelopment: boolean,
): TargetCheck {
  if (!urls.app || !urls.migration) {
    return { ok: false, reason: 'DATABASE_URL and MIGRATION_DATABASE_URL must both be set.' };
  }
  if (allowNonDevelopment) {
    return { ok: true, reason: '' };
  }
  if (env.NODE_ENV === 'production') {
    return { ok: false, reason: 'NODE_ENV is production. The board seed only runs in development.' };
  }
  if (!isDevelopmentUrl(urls.app) || !isDevelopmentUrl(urls.migration)) {
    return {
      ok: false,
      reason:
        'The database is not on this machine. The board seed and reset only run against a development database (localhost). Pass --allow-non-development only if you are certain it is not the live camp data.',
    };
  }

  return { ok: true, reason: '' };
}
