import { describe, expect, it } from 'vitest';
import { onSiteHref, parseOnSiteQuery } from '@buxa/shared/attendance/onSiteQuery';
import { peoplePageHref } from '@buxa/shared/people/listQuery';
import { searchCookie, withSearch } from './search';

describe('name searches stay out of the address', () => {
  it('leaves the name out of every list address', () => {
    expect(peoplePageHref({ q: 'Lee', role: 'camper', page: 1 }, 2)).toBe('/camp/people?page=2&role=camper');
    expect(onSiteHref('/camp/on-site', parseOnSiteQuery({ q: 'Lee', who: 'staff' }))).toBe('/camp/on-site?who=staff');
  });

  it('keeps the search in a short-lived camp cookie and removes it when cleared', () => {
    expect(searchCookie('s', 'Ann Lee', true)).toBe('s=Ann%20Lee; Path=/camp; Max-Age=600; SameSite=Lax; Secure');
    expect(searchCookie('s', '  ', false)).toBe('s=; Path=/camp; Max-Age=0; SameSite=Lax');
  });

  it('reads the search from storage only', () => {
    expect(withSearch({ q: 'from-address', page: '2' }, 'stored')).toEqual({ q: 'stored', page: '2' });
  });
});
