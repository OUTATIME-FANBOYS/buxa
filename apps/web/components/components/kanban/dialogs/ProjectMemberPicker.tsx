'use client';

import { useState } from 'react';
import { Button, Checkbox, Icon, SearchField, TextField } from '@/components/atoms';

/*
 * Picks who can see a project (docs/phases/05-staff-board.md, decisions 5 and 6). Only people already in the camp are listed: an outside
 * person needs the person and login split first (docs/adr/0003, decision 2), so the invite section is a disabled placeholder that sends nothing.
 * The creator is always a member: they are preselected, locked, and listed once, as the first row, so they cannot be taken off the project they are making.
 * Search narrows the list only; "Select all" picks the people the search shows, not the hidden ones.
 */

export interface PickerPerson {
  id: string;
  name: string;
}

export function ProjectMemberPicker({
  people,
  creatorId,
  selectedIds,
  onChange,
}: {
  people: readonly PickerPerson[];
  creatorId: string;
  /** Everyone on the project, the creator included. */
  selectedIds: readonly string[];
  onChange: (ids: string[]) => void;
}) {
  const [query, setQuery] = useState('');
  const creator = people.find(p => p.id === creatorId) ?? { id: creatorId, name: 'You' };
  const selected = new Set([creatorId, ...selectedIds]);
  const byName = (a: PickerPerson, b: PickerPerson) => a.name.localeCompare(b.name);
  // The creator is shown only as a chip, so the list holds everyone else: picked people first, then the rest, each A to Z.
  const others = people.filter(p => p.id !== creatorId);
  const pickedOthers = others.filter(p => selected.has(p.id)).sort(byName);
  const restOthers = others.filter(p => !selected.has(p.id)).sort(byName);
  const listed = [...pickedOthers, ...restOthers];
  const needle = query.trim().toLowerCase();
  const shown = listed.filter(p => p.name.toLowerCase().includes(needle));
  const chips = [creator, ...pickedOthers];
  const pickedCount = pickedOthers.length;

  const toggle = (id: string, on: boolean) =>
    onChange(on ? [...selectedIds.filter(x => x !== id), id] : selectedIds.filter(x => x !== id));

  return (
    <fieldset className="stack buxa:border-0 buxa:p-0 buxa:m-0 buxa:min-w-0">
      <legend className="buxa:text-[length:var(--fs-s)] buxa:font-semibold buxa:text-[var(--text-2)]">
        Who can see this project
      </legend>
      <span className="buxa:text-[length:var(--fs-s)] buxa:text-[var(--text-3)]">
        Admins can always see it. Pick the other people who should see it; you can change this later.
      </span>

      <SearchField aria-label="Search people" placeholder="Search people" value={query} onChange={setQuery} />

      <ul
        aria-label="Selected people"
        className="row buxa:flex-wrap buxa:list-none buxa:p-0 buxa:m-0 buxa:gap-[var(--s2)]"
      >
        {chips.map(person => {
          const isCreator = person.id === creatorId;

          return (
            <li
              key={person.id}
              className="buxa:inline-flex buxa:items-center buxa:gap-1 buxa:rounded-full buxa:border buxa:border-[var(--line)] buxa:py-[2px] buxa:pl-[10px] buxa:pr-[4px] buxa:text-[length:var(--fs-s)]"
            >
              {person.name}
              {isCreator ? (
                <span className="buxa:inline-flex buxa:items-center buxa:gap-1 buxa:pr-[6px] buxa:text-[var(--text-3)]">
                  <Icon name="user" size={12} /> Creator
                </span>
              ) : (
                <button
                  type="button"
                  aria-label={`Remove ${person.name}`}
                  onClick={() => toggle(person.id, false)}
                  className="buxa:inline-flex buxa:items-center buxa:justify-center buxa:w-[22px] buxa:h-[22px] buxa:rounded-full buxa:text-[var(--muted)]! buxa:hover:bg-[var(--hover)]!"
                >
                  <Icon name="x" size={12} />
                </button>
              )}
            </li>
          );
        })}
      </ul>

      <div className="row buxa:justify-between buxa:items-center buxa:gap-[var(--s2)]">
        <span className="buxa:text-[length:var(--fs-s)] buxa:text-[var(--text-2)]">{selected.size} selected</span>
        <div className="row buxa:gap-[var(--s1)]">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={shown.length === 0}
            onClick={() => onChange([...new Set([...selectedIds, ...shown.map(p => p.id)])])}
          >
            Select all
          </Button>
          <Button type="button" variant="ghost" size="sm" disabled={pickedCount === 0} onClick={() => onChange([])}>
            Clear
          </Button>
        </div>
      </div>

      <ul className="stack buxa:list-none buxa:p-0 buxa:m-0">
        {shown.map(person => (
          <li key={person.id}>
            <Checkbox isSelected={selected.has(person.id)} onChange={on => toggle(person.id, on)}>
              {person.name}
            </Checkbox>
          </li>
        ))}
      </ul>
      {shown.length === 0 && (
        <p className="buxa:m-0 buxa:text-[length:var(--fs-s)] buxa:text-[var(--text-3)]" role="status">
          No one matches
        </p>
      )}

      <div className="stack">
        <TextField
          label="Invite by email"
          type="email"
          isDisabled
          placeholder="name@example.com"
          hint={
            <span className="buxa:text-[var(--text-3)] buxa:cursor-not-allowed">
              Inviting people from outside the camp is coming soon.
            </span>
          }
        />
        <Button
          type="button"
          variant="secondary"
          icon="mail"
          fullWidth
          disabled
          aria-disabled="true"
          className="buxa:cursor-not-allowed buxa:text-[var(--text-3)]"
        >
          Send invite
        </Button>
      </div>
    </fieldset>
  );
}
