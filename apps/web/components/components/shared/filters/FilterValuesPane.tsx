'use client';

import { useState } from 'react';
import { Button, DatePicker } from '@/components/atoms';
import {
  applyChoice,
  applyRange,
  clearKind,
  SEARCH_THRESHOLD,
  type FilterKind,
  type FilterValues,
} from './filterState';

/**
 * The values of one filter kind, shown in the flyout beside the kind menu. A choice lists "All" (checked when nothing is applied)
 * and each value (the applied one checked), with a "Filter to..." search when the list is long. The date range has a from and a
 * to date and Apply, and "All" clears both ends. Each action hands the next values to `onChoose`.
 */
export function FilterValuesPane({
  kind,
  values,
  onChoose,
}: {
  kind: FilterKind;
  values: FilterValues;
  onChoose: (next: FilterValues) => void;
}) {
  if (kind.type === 'range') {
    return (
      <RangePane
        from={values[kind.fromParam] ?? ''}
        to={values[kind.toParam] ?? ''}
        onApply={(from, to) => onChoose(applyRange(kind, values, from, to))}
        onAll={() => onChoose(clearKind(kind, values))}
      />
    );
  }

  return <ChoicePane kind={kind} values={values} onChoose={onChoose} />;
}

function ChoicePane({
  kind,
  values,
  onChoose,
}: {
  kind: Extract<FilterKind, { type: 'choice' }>;
  values: FilterValues;
  onChoose: (next: FilterValues) => void;
}) {
  const [query, setQuery] = useState('');
  const options = kind.options(values);
  const current = values[kind.param] ?? '';
  const needle = query.trim().toLowerCase();
  const shown = needle === '' ? options : options.filter(option => option.label.toLowerCase().includes(needle));

  return (
    <div role="menu" aria-label={kind.label} data-menu-flyout className="filter-values">
      {options.length > SEARCH_THRESHOLD && (
        <input
          type="search"
          className="filter-values-search"
          aria-label={`Filter to ${kind.label.toLowerCase()}`}
          placeholder="Filter to..."
          autoComplete="off"
          value={query}
          onChange={event => setQuery(event.target.value)}
        />
      )}
      <Button
        variant="ghost"
        size="sm"
        role="menuitemradio"
        aria-checked={current === ''}
        className="filter-value"
        onClick={() => onChoose(applyChoice(kind, values, ''))}
      >
        All
      </Button>
      {shown.map(option => (
        <Button
          key={option.value}
          variant="ghost"
          size="sm"
          role="menuitemradio"
          aria-checked={option.value === current}
          className="filter-value"
          onClick={() => onChoose(applyChoice(kind, values, option.value))}
        >
          {option.label}
        </Button>
      ))}
    </div>
  );
}

function RangePane({
  from,
  to,
  onApply,
  onAll,
}: {
  from: string;
  to: string;
  onApply: (from: string, to: string) => void;
  onAll: () => void;
}) {
  const [start, setStart] = useState(from);
  const [end, setEnd] = useState(to);

  return (
    <div role="menu" aria-label="Date range" data-menu-flyout className="filter-values filter-range">
      <Button
        variant="ghost"
        size="sm"
        role="menuitemradio"
        aria-checked={from === '' && to === ''}
        className="filter-value"
        onClick={onAll}
      >
        All
      </Button>
      <DatePicker label="From" value={start} onChange={next => setStart(next ?? '')} isRequired />
      <DatePicker label="To" value={end} onChange={next => setEnd(next ?? '')} isRequired />
      <Button variant="primary" size="sm" disabled={start === '' || end === ''} onClick={() => onApply(start, end)}>
        Apply
      </Button>
    </div>
  );
}
