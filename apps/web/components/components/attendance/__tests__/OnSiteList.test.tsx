import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { parseOnSiteQuery, type OnSiteRowView } from '@buxa/shared';
import { OnSiteList, type OnSiteListPage } from '../OnSiteList';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace() {}, refresh() {} }) }));
vi.mock('../OnSiteRow', () => ({
  ON_SITE_LIST_ID: 'on-site-list',
  OnSiteRow: ({ row }: { row: OnSiteRowView }) => <li>{row.name}</li>,
}));

const row: OnSiteRowView = {
  personId: '1',
  name: 'Owen Adeyemi',
  arrivedAt: '09:00',
  place: null,
  isMinor: null,
  pickupOptions: [],
};

const list: OnSiteListPage = {
  rows: [row],
  total: 120,
  matching: 120,
  page: 2,
  pageCount: 3,
  from: 51,
  to: 100,
  who: { all: 120, campers: 110, staff: 10 },
  places: [{ id: 's-1', name: 'Week 1' }],
  earlierCount: 4,
};

const render = (query: Record<string, string>, page: OnSiteListPage = list) =>
  renderToStaticMarkup(
    <OnSiteList
      title="On site"
      subtitle="120 people on site now"
      query={parseOnSiteQuery(query)}
      list={page}
      canRecord
      canOverride={false}
    />,
  );

describe('OnSiteList', () => {
  it('offers the search and filters with their counts, holding what the address says', () => {
    const html = render({ q: 'owen', who: 'staff', place: 's-1' });

    expect(html).toContain('aria-label="Search people on site"');
    expect(html).toContain('value="owen"');
    expect(html).toContain('aria-label="Who: Staff (10)"');
    expect(html).toContain('aria-label="Session or class: Week 1"');
    expect(html).toContain('aria-label="Order: Earliest arrival first"');
    // The search form carries them, so typing a name keeps the filters.
    expect(html).toContain('name="who" value="staff"');
    expect(html).toContain('name="place" value="s-1"');
    expect(html).toContain('Here since before today (4)');
  });

  it('pages the list, keeping the filters in each page link', () => {
    const html = render({ who: 'campers', page: '2' });

    expect(html).toContain('Showing 51–100 of 120');
    expect(html).toContain('href="/camp/on-site?who=campers"');
    expect(html).toContain('href="/camp/on-site?who=campers&amp;page=3"');
  });

  it('says so when nobody matches, and hides what has nothing to offer', () => {
    const html = render({}, { ...list, rows: [], matching: 0, pageCount: 1, places: [], earlierCount: 0 });

    expect(html).toContain('No one on site matches these filters.');
    expect(html).not.toContain('Session or class');
    expect(html).not.toContain('since before today');
    expect(html).not.toContain('Pages of people on site');
  });
});
