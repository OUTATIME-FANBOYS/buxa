/**
 * Name searches are held in a short-lived cookie, never in the address: a name in the address stays in the browser history of a
 * shared desk device and in the host's access log.
 */
export const SEARCH_COOKIES = {
  people: 'buxa_search_people',
  household: 'buxa_search_household',
  onSite: 'buxa_search_onsite',
} as const;

const KEEP_SECONDS = 600;

/** The `document.cookie` text that stores one search, or removes it when the text is empty. */
export function searchCookie(name: string, value: string, secure: boolean): string {
  const text = value.trim().slice(0, 80);
  const age = text === '' ? 0 : KEEP_SECONDS;

  return `${name}=${encodeURIComponent(text)}; Path=/camp; Max-Age=${age}; SameSite=Lax${secure ? '; Secure' : ''}`;
}

/** The page's parameters with `q` taken from the stored search. A `q` in the address is ignored. */
export function withSearch(
  searchParams: Record<string, string | string[] | undefined>,
  stored: string | undefined,
): Record<string, string | string[] | undefined> {
  return { ...searchParams, q: stored };
}
