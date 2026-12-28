'use client';

import { useState } from 'react';
import { onSiteHref, type OnSiteQuery, type OnSiteRowView, type OnSitePage } from '@buxa/shared';
import { Button, SearchField, Select, Toggle } from '@/components/atoms';
import { PageHeaderRow } from '@/components/components';
import { LiveSearchForm } from '@/components/components/people';
import { ROUTES } from '@/config/routes';
import { OnSiteRow, ON_SITE_LIST_ID } from './OnSiteRow';

export type OnSiteListPage = Omit<OnSitePage, 'entries'> & { rows: OnSiteRowView[] };

/**
 * One page of the people on site. The search and the filters are one form that writes the address as it changes, so the server
 * does the filtering over everyone and a refresh keeps the view. Changing a filter goes back to the first page.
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
  const [earlierOnly, setEarlierOnly] = useState(query.earlierOnly);
  const { rows, who } = list;
  const pageHref = (page: number) => onSiteHref(ROUTES.onSite, { ...query, page });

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
        <div className="onsite-filters">
          <Select
            label="Who"
            hideLabel
            name="who"
            placeholder={`Everyone (${who.all})`}
            defaultValue={query.who === 'all' ? '' : query.who}
            options={[
              { value: 'campers', label: `Campers (${who.campers})` },
              { value: 'staff', label: `Staff (${who.staff})` },
            ]}
          />
          {list.places.length > 0 && (
            <Select
              label="Session or class"
              hideLabel
              name="place"
              placeholder="All sessions and classes"
              defaultValue={query.place}
              options={list.places.map(place => ({ value: place.id, label: place.name }))}
            />
          )}
          <Select
            label="Order"
            hideLabel
            name="order"
            placeholder="Earliest arrival first"
            defaultValue={query.order === 'newest' ? 'newest' : ''}
            options={[{ value: 'newest', label: 'Latest arrival first' }]}
          />
          {(list.earlierCount > 0 || query.earlierOnly) && (
            <Toggle
              label={`Here since before today (${list.earlierCount})`}
              showLabel
              name="earlier"
              isSelected={earlierOnly}
              onChange={setEarlierOnly}
            />
          )}
        </div>
      </LiveSearchForm>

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
