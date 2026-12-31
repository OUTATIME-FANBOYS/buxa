import type { CookieOptions } from '@supabase/ssr';

/**
 * The attributes every cookie we set carries, defined once. HttpOnly keeps script from reading it, SameSite=Lax keeps it off
 * cross-site POSTs, and Secure keeps it off plain HTTP in production. The library's own default is NOT HttpOnly, so we force it.
 */
export function hardenCookie(options: CookieOptions = {}): CookieOptions {
  return { ...options, httpOnly: true, sameSite: 'lax', path: '/', secure: process.env.NODE_ENV === 'production' };
}

/**
 * How long the session cookies last without use. They are written again each time the access token is renewed, so a device left
 * unused for this long is signed out.
 */
export const SESSION_IDLE_SECONDS = 7 * 24 * 60 * 60;

/** A removal (maxAge 0) stays a removal; anything longer than the idle limit is cut to it. */
const capped = (options: CookieOptions): CookieOptions =>
  options.maxAge ? { ...options, maxAge: Math.min(options.maxAge, SESSION_IDLE_SECONDS) } : options;

/** Applies `hardenCookie` to a list the Supabase client asks us to write (new tokens, or removal on sign-out). */
export const hardenAll = <T extends { options: CookieOptions }>(cookies: readonly T[]): T[] =>
  cookies.map(cookie => ({ ...cookie, options: capped(hardenCookie(cookie.options)) }));
