'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { onSiteHref, type OnSiteQuery, type OnSiteRowView, type OnSitePage } from '@buxa/shared';
import { Button, HiddenField, SearchField, Toggle } from '@/components/atoms';
import { PageHeaderRow } from '@/components/components';
import { LiveSearchForm } from '@/components/components/people';
import { FilterMenu } from './FilterMenu';
import { ROUTES } from '@/config/routes';
import { OnSiteRow, ON_SITE_LIST_ID } from './OnSiteRow';

export type OnSiteListPage = Omit<OnSitePage, 'entries'> & { rows: OnSiteRowView[] };

/**
 * One page of the people on site. The search and the filters write the address as they change, so the server does the filtering
 * over everyone and a refresh keeps the view. Changing either goes back to the first page.
 */
export function OnSiteList({
  title,
  subtitle,
  query,
  list,
  canRecord,
  canOverride,
}: {
  title: string;
  subtitle: string;
  query: OnSiteQuery;
  list: OnSiteListPage;
  canRecord: boolean;
  canOverride: boolean;
}) {
  const router = useRouter();
  const [earlierOnly, setEarlierOnly] = useState(query.earlierOnly);
  const { rows, who } = list;
  const pageHref = (page: number) => onSiteHref(ROUTES.onSite, { ...query, page });
  // A filter shows its first page. replace, so the Back button leaves the page rather than undoing filters one by one.
  const filterBy = (change: Partial<OnSiteQuery>) =>
    router.replace(onSiteHref(ROUTES.onSite, { ...query, ...change, page: 1 }), { scroll: false });

  return (
    <div className="onsite-page">
      <LiveSearchForm action={ROUTES.onSite} className="onsite-controls">
        <PageHeaderRow
          title={title}
          subtitle={subtitle}
          controls={
            <div className="onsite-search">
              <SearchField
                className="search-local search-expand"
                aria-label="Search people on site"
                placeholder="Search by name"
                name="q"
                defaultValue={query.name}
              />
            </div>
          }
        />
        {/* The search rewrites the address from this form, so it carries the filters chosen outside it. */}
        {query.who !== 'all' && <HiddenField name="who" value={query.who} />}
        {query.place && <HiddenField name="place" value={query.place} />}
        {query.order !== 'oldest' && <HiddenField name="order" value={query.order} />}
        {query.earlierOnly && <HiddenField name="earlier" value="on" />}
      </LiveSearchForm>
      <div className="filters onsite-filters" role="group" aria-label="Filters and order">
        <FilterMenu
          label="Who"
          value={query.who}
          options={[
            { value: 'all', label: `Everyone (${who.all})` },
            { value: 'campers', label: `Campers (${who.campers})` },
            { value: 'staff', label: `Staff (${who.staff})` },
          ]}
          onChange={value => filterBy({ who: value })}
        />
        {list.places.length > 0 && (
          <FilterMenu
            label="Session or class"
            value={query.place ?? ''}
            options={[
              { value: '', label: 'All sessions and classes' },
              ...list.places.map(place => ({ value: place.id, label: place.name })),
            ]}
            searchable
            onChange={value => filterBy({ place: value || null })}
          />
        )}
        <FilterMenu
          label="Order"
          value={query.order}
          options={[
            { value: 'oldest', label: 'Earliest arrival first' },
            { value: 'newest', label: 'Latest arrival first' },
          ]}
          onChange={value => filterBy({ order: value })}
        />
        {(list.earlierCount > 0 || query.earlierOnly) && (
          <Toggle
            label={`Here since before today (${list.earlierCount})`}
            showLabel
            name="earlier"
            isSelected={earlierOnly}
            onChange={value => {
              setEarlierOnly(value);
              filterBy({ earlierOnly: value });
            }}
          />
        )}
      </div>

      <div id={ON_SITE_LIST_ID} tabIndex={-1} className="onsite-wrap">
        {rows.length === 0 ? (
          <p className="class-helper" role="status">
            No one on site matches these filters.
          </p>
        ) : (
          <ul className="onsite-list" aria-label="People on site">
            {rows.map(row => (
              <OnSiteRow key={row.personId} row={row} canRecord={canRecord} canOverride={canOverride} />
            ))}
          </ul>
        )}
        {list.pageCount > 1 && (
          <nav className="pagination" aria-label="Pages of people on site">
            <p className="pagination__status muted">{`Showing ${list.from}–${list.to} of ${list.matching}`}</p>
            {list.page > 1 && (
              <Button variant="glass" size="sm" href={pageHref(list.page - 1)}>
                Previous
              </Button>
            )}
            {list.page < list.pageCount && (
              <Button variant="glass" size="sm" href={pageHref(list.page + 1)}>
                Next
              </Button>
            )}
          </nav>
        )}
      </div>
    </div>
  );
}
