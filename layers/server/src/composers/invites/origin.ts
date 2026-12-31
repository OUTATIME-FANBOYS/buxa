import 'server-only';
import { headers } from 'next/headers';

/**
 * The address that invite, family and check-in links are built from. APP_URL, when set, is the only source. Without it the
 * address is the Host the request was sent to; a forwarded host is never used, because a caller can set that header.
 */
export function originFrom(h: Pick<Headers, 'get'>, appUrl: string | undefined): string {
  if (appUrl) {
    return new URL(appUrl).origin;
  }
  const proto = h.get('x-forwarded-proto')?.split(',')[0]?.trim() === 'https' ? 'https' : 'http';

  return `${proto}://${h.get('host') ?? 'localhost:3000'}`;
}

export async function requestOrigin(): Promise<string> {
  return originFrom(await headers(), process.env.APP_URL?.trim());
}
