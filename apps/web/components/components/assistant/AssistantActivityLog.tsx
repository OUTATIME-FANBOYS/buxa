'use client';

import { useState } from 'react';
import { Button, Pagination, SearchField } from '@/components/atoms';
import { ActivityList } from './ActivityList';
import { activityCsv } from './activityCsv';
import type { ActivityView } from './activityRow';

/** The whole activity log: search, pages and a CSV file of what the search shows. */
export function AssistantActivityLog({ rows }: { rows: ActivityView[] }) {
  const [query, setQuery] = useState('');
  const wanted = query.trim().toLowerCase();
  const shown = rows.filter(row =>
    [row.title, row.person, row.area, row.status.label].some(text => text.toLowerCase().includes(wanted)),
  );

  function download() {
    const url = URL.createObjectURL(new Blob([activityCsv(shown)], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'ask-buxa-activity.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="panel assistant-log" aria-label="Activity">
      <div className="assistant-log-tools">
        <SearchField
          className="search-local search-expand"
          aria-label="Search activity"
          placeholder="Search by person, action, area or result"
          value={query}
          onChange={setQuery}
        />
        <Button type="button" variant="glass" size="sm" icon="download" disabled={!shown.length} onClick={download}>
          Download CSV
        </Button>
      </div>
      {shown.length === 0 ? (
        <p className="muted">{rows.length === 0 ? 'Nothing yet.' : 'Nothing matches that search.'}</p>
      ) : (
        <Pagination items={shown} pageSize={20} resetKey={query} label="Pages of activity">
          {page => <ActivityList rows={page} />}
        </Pagination>
      )}
    </section>
  );
}
