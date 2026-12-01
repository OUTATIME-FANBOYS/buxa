'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { VIEWER_TIME_ZONE_COOKIE, isValidTimeZone } from '@buxa/shared';

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

/** The value of a cookie in `document.cookie`, or null when it is not set. */
function readCookie(name: string): string | null {
  const prefix = `${name}=`;
  const entry = document.cookie.split('; ').find(part => part.startsWith(prefix));

  return entry ? entry.slice(prefix.length) : null;
}

/**
 * Tells the server this browser's time zone. When the cookie is missing or holds another zone, it writes the zone name (and nothing
 * else about the person) for one year, SameSite=Lax, then refreshes the page so the times render in it. Renders nothing.
 */
export function ViewerTimeZone() {
  const router = useRouter();

  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!isValidTimeZone(zone) || readCookie(VIEWER_TIME_ZONE_COOKIE) === zone) {
      return;
    }
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${VIEWER_TIME_ZONE_COOKIE}=${zone}; Path=/; Max-Age=${ONE_YEAR_SECONDS}; SameSite=Lax${secure}`;
    router.refresh();
  }, [router]);

  return null;
}
