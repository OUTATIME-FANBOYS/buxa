import type { OnSiteQuery } from './types';

export const ON_SITE_PAGE_SIZE = 50;

type Params = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined): string => (Array.isArray(value) ? value[0] : value) ?? '';

/** Reads the On site address. Anything missing or unknown falls back to showing everyone, oldest first. */
export function parseOnSiteQuery(params: Params): OnSiteQuery {
  const who = first(params.who);
  const page = Number(first(params.page));

  return {
    name: first(params.q).trim(),
    who: who === 'campers' || who === 'staff' ? who : 'all',
    place: first(params.place) || null,
    order: first(params.order) === 'newest' ? 'newest' : 'oldest',
    earlierOnly: first(params.earlier) !== '',
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

/** The address of a query, leaving out whatever is at its default. */
export function onSiteHref(action: string, query: OnSiteQuery): string {
  const params = new URLSearchParams();
  if (query.name) {
    params.set('q', query.name);
  }
  if (query.who !== 'all') {
    params.set('who', query.who);
  }
  if (query.place) {
    params.set('place', query.place);
  }
  if (query.order !== 'oldest') {
    params.set('order', query.order);
  }
  if (query.earlierOnly) {
    params.set('earlier', 'on');
  }
  if (query.page > 1) {
    params.set('page', String(query.page));
  }

  return params.size > 0 ? `${action}?${params.toString()}` : action;
}
