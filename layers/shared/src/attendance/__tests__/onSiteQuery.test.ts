import { describe, expect, it } from 'vitest';
import { onSiteHref, parseOnSiteQuery } from '../onSiteQuery';

describe('on-site address', () => {
  it('shows everyone, oldest first, when the address says nothing or something unknown', () => {
    const everyone = { name: '', who: 'all', place: null, order: 'oldest', earlierOnly: false, page: 1 };

    expect(parseOnSiteQuery({})).toEqual(everyone);
    expect(parseOnSiteQuery({ who: 'aliens', order: 'sideways', page: '-3', place: '' })).toEqual(everyone);
  });

  it('reads back what it writes', () => {
    const query = parseOnSiteQuery({
      q: ' ada ',
      who: 'staff',
      place: 's-1',
      order: 'newest',
      earlier: 'on',
      page: '3',
    });
    const href = onSiteHref('/camp/on-site', query);

    // The name is kept out of the address, so everything but the name reads back.
    expect(href).toBe('/camp/on-site?who=staff&place=s-1&order=newest&earlier=on&page=3');
    expect(parseOnSiteQuery(Object.fromEntries(new URL(href, 'http://x').searchParams))).toEqual({
      ...query,
      name: '',
    });
    expect(onSiteHref('/camp/on-site', parseOnSiteQuery({}))).toBe('/camp/on-site');
  });
});
