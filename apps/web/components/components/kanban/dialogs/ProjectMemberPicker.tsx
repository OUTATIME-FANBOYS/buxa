'use client';

import { useState } from 'react';
import { Button, Checkbox, Icon, SearchField, TextField } from '@/components/atoms';

/*
 * Picks who can see a project (docs/phases/05-staff-board.md, decisions 5 and 6). Only people already in the camp are listed: an outside
 * person needs the person and login split first (docs/adr/0003, decision 2), so the invite row is a disabled placeholder that sends nothing.
 * The creator is always a member: they are preselected and locked, so they cannot be taken off the project they are making.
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
  const listed = people.some(p => p.id === creatorId) ? people : [{ id: creatorId, name: 'You' }, ...people];
  const selected = new Set([creatorId, ...selectedIds]);
  const needle = query.trim().toLowerCase();
  const shown = listed.filter(p => p.name.toLowerCase().includes(needle));
  const shownPickable = shown.filter(p => p.id !== creatorId);
  const chips = listed.filter(p => selected.has(p.id));
  const pickedCount = selectedIds.filter(id => id !== creatorId).length;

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

      <div className="row buxa:gap-[var(--s2)]">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          icon="users"
          disabled={shownPickable.length === 0}
          onClick={() => onChange([...new Set([...selectedIds, ...shownPickable.map(p => p.id)])])}
        >
          Select all
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={pickedCount === 0} onClick={() => onChange([])}>
          Clear
        </Button>
      </div>

      <SearchField aria-label="Search people" placeholder="Search people" value={query} onChange={setQuery} />

      <ul className="stack buxa:list-none buxa:p-0 buxa:m-0">
        {shown.map(person => {
          const isCreator = person.id === creatorId;

          return (
            <li key={person.id}>
              <Checkbox
                isSelected={selected.has(person.id)}
                isDisabled={isCreator}
                onChange={on => toggle(person.id, on)}
              >
                {person.name}
                {isCreator && (
                  <span className="buxa:inline-flex buxa:items-center buxa:gap-1 buxa:text-[var(--text-3)]">
                    {' '}
                    <Icon name="user" size={14} /> Creator, always a member
                  </span>
                )}
              </Checkbox>
            </li>
          );
        })}
      </ul>
      {shown.length === 0 && (
        <p className="buxa:m-0 buxa:text-[length:var(--fs-s)] buxa:text-[var(--text-3)]" role="status">
          No one matches
        </p>
      )}

      <div className="row buxa:items-end buxa:gap-[var(--s2)]">
        <TextField
          label="Invite by email"
          type="email"
          isDisabled
          placeholder="name@example.com"
          hint="Inviting people from outside the camp is coming soon."
        />
        <Button type="button" variant="secondary" icon="mail" disabled>
          Send invite
        </Button>
      </div>
    </fieldset>
  );
}
