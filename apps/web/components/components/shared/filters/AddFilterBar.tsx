'use client';

import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/atoms';
import { Popover } from '../Popover';
import { FilterValuesPane } from './FilterValuesPane';
import { appliedChips, filterHref, keyOf, type FilterKind, type FilterValues } from './filterState';

/**
 * The "Add filter" bar. The button opens a menu of filter kinds; choosing one opens its values beside the menu. Each applied
 * filter shows as a removable chip with its kind and value. The applied values come from the address (`values`), and every change
 * replaces the address, so refresh and back keep the filters and the server renders the same list the bar shows.
 */
export function AddFilterBar({
  action,
  kinds,
  values,
}: {
  /** The list's own address; the filters are added to it as query parameters. */
  action: string;
  kinds: readonly FilterKind[];
  /** The applied values, read from the address. */
  values: FilterValues;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [menuOpen, setMenuOpen] = useState(false);
  // The kind whose values are open, by key: the kinds are rebuilt on each render, so the key is what stays the same.
  const [picked, setPicked] = useState<string | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const kindRows = useRef(new Map<string, HTMLElement>());
  const pickedKind = kinds.find(kind => keyOf(kind) === picked);
  const pickedRow = picked === null ? undefined : kindRows.current.get(picked);
  const chips = appliedChips(kinds, values);

  const go = (next: FilterValues) => {
    setPicked(null);
    setMenuOpen(false);
    startTransition(() => router.replace(filterHref(action, kinds, next), { scroll: false }));
  };
  const closeAll = () => {
    setPicked(null);
    setMenuOpen(false);
  };

  return (
    <div className="filter-bar" role="group" aria-label="Filters">
      <Button
        ref={addButton}
        variant="secondary"
        size="sm"
        icon="filter"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => (menuOpen ? closeAll() : setMenuOpen(true))}
      >
        Add filter
      </Button>
      {chips.map(chip => (
        <span key={chip.key} className="filter-chip">
          <span className="filter-chip-kind">{chip.label}</span>
          <span className="filter-chip-value">{chip.value}</span>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            icon="x"
            className="filter-chip-remove"
            aria-label={`Remove the ${chip.label} filter: ${chip.value}`}
            onClick={() => go(chip.remove)}
          />
        </span>
      ))}
      {menuOpen && addButton.current && (
        <Popover anchor={addButton.current} onClose={closeAll} label="Add filter" className="menu filter-menu">
          <div role="menu" aria-label="Filter kinds" className="filter-kinds">
            {kinds.map(kind => (
              <Button
                key={keyOf(kind)}
                variant="ghost"
                size="sm"
                role="menuitem"
                aria-haspopup="menu"
                ref={row => {
                  if (row) {
                    kindRows.current.set(keyOf(kind), row);
                  }
                }}
                aria-expanded={picked === keyOf(kind)}
                className="filter-kind"
                onClick={() => setPicked(current => (current === keyOf(kind) ? null : keyOf(kind)))}
              >
                {kind.label}
              </Button>
            ))}
          </div>
        </Popover>
      )}
      {menuOpen && pickedKind && pickedRow && (
        <Popover
          anchor={pickedRow}
          onClose={() => setPicked(null)}
          side="beside"
          label={pickedKind.label}
          className="menu menu-flyout filter-values-pop"
        >
          <FilterValuesPane kind={pickedKind} values={values} onChoose={go} />
        </Popover>
      )}
    </div>
  );
}
