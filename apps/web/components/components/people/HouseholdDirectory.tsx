'use client';

import { useState } from 'react';
import type { Household } from '@buxa/contracts';
import { SearchField, Pagination } from '@/components/atoms';
import { Segmented } from '@/components/elements';
import { HouseholdCard } from './HouseholdCard';
import { hasPickupRestriction, matchesHousehold } from './householdRoles';

const PAGE_SIZE = 12;

type Filter = 'all' | 'restricted';

/**
 * The Households tab: a card per family, with its children, its adults and who may collect. Search matches the family's name or a
 * member's, as you type. Staff can narrow to families with a guardian who may not collect. There is no add button here:
 * households are made from the add-person form, and edited on their own page.
 */
export function HouseholdDirectory({ households, query }: { households: readonly Household[]; query: string }) {
  const [search, setSearch] = useState(query);
  const [onlyRestricted, setOnlyRestricted] = useState(false);
  const restricted = households.filter(hasPickupRestriction);
  const pool = onlyRestricted ? restricted : households;
  const shown = pool.filter(household => matchesHousehold(household, search));

  if (households.length === 0) {
    return <p className="muted">No households yet. A family appears here once a child is added to it.</p>;
  }

  return (
    <div className="stack">
      <div className="household-tools">
        <SearchField
          className="search-local search-expand"
          aria-label="Search households by name"
          placeholder="Family, child or guardian"
          value={search}
          onChange={setSearch}
          maxLength={80}
        />
        {restricted.length > 0 && (
          <Segmented<Filter>
            label="Which households"
            value={onlyRestricted ? 'restricted' : 'all'}
            options={[
              { value: 'all', label: `All households ${households.length}` },
              { value: 'restricted', label: `Pick-up restrictions ${restricted.length}` },
            ]}
            onChange={filter => setOnlyRestricted(filter === 'restricted')}
          />
        )}
      </div>
      {shown.length === 0 ? (
        <p className="muted">No household matches that search.</p>
      ) : (
        <Pagination
          items={shown}
          pageSize={PAGE_SIZE}
          resetKey={`${onlyRestricted}:${search}`}
          label="Pages of households"
        >
          {page => (
            <ul className="household-grid" aria-label="Households">
              {page.map(household => (
                <HouseholdCard key={household.id} household={household} />
              ))}
            </ul>
          )}
        </Pagination>
      )}
    </div>
  );
}
