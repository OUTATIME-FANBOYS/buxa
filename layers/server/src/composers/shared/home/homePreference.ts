import { cookies } from 'next/headers';
import { HOME_ORDER, type Home } from '@buxa/domain';
import { hardenCookie } from '../../../shared/session/cookies';

/** The cookie that remembers the portal the person last switched to. A preference only: resolveHome uses it when it still qualifies. */
export const HOME_COOKIE = 'buxa-home';
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

/** Narrows a stored value to a real Home, so a tampered or stale cookie is ignored rather than trusted. */
export const parseHome = (value: string | undefined): Home | null => HOME_ORDER.find(home => home === value) ?? null;

/** The portal the person last chose, or null when they have not chosen one (or the cookie is not a portal). */
export async function preferredHome(): Promise<Home | null> {
  return parseHome((await cookies()).get(HOME_COOKIE)?.value);
}

/** Remember the chosen portal. Only callable from a Server Action or Route Handler (it writes a cookie). */
export async function rememberHome(home: Home): Promise<void> {
  (await cookies()).set(HOME_COOKIE, home, hardenCookie({ maxAge: ONE_YEAR_SECONDS }));
}
