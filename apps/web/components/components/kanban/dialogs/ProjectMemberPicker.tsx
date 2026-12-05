'use client';

import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { Button, Icon, SearchField, TextField } from '@/components/atoms';
import { rankByName } from './fuzzyMatch';

/*
 * Picks who can see a project (docs/phases/05-staff-board.md, decisions 5 and 6). Only people already in the camp are listed: an outside
 * person needs the person and login split first (docs/adr/0003, decision 2), so the invite section is a disabled placeholder that sends nothing.
 * The creator is always a member: they are locked as the first chip, and never appear in the dropdown, so their name shows once.
 * The search field is the only people control: typing (or focusing it, or pressing an arrow key) opens a combobox of matching people.
 * Enter or a click toggles a person; the dropdown stays open so several people can be picked in one go. Escape closes it.
 * "Select all" picks everyone the search matches; "Clear" unpicks everyone but the creator.
 */

export interface PickerPerson {
  id: string;
  name: string;
}

const AVATAR_TONES = ['accent', 'ok', 'warn', 'crit', 'agent'] as const;

/** Up to two letters: the first letter of the first and the last word. */
export function avatarInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return '?';
  }
  const first = words[0].charAt(0);
  const last = words.length > 1 ? words[words.length - 1].charAt(0) : '';

  return (first + last).toUpperCase();
}

/** A fixed tone per person, chosen by a hash of the id, so the same person keeps the same colour. */
export function avatarTone(id: string): (typeof AVATAR_TONES)[number] {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }

  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

const OPTION_HEIGHT = 36;

const optionIdFor = (listboxId: string, index: number) => `${listboxId}-option-${index}`;
const VISIBLE_ROWS = 8;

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
  const listboxId = useId();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const creator = people.find(p => p.id === creatorId) ?? { id: creatorId, name: 'You' };
  const byName = (a: PickerPerson, b: PickerPerson) => a.name.localeCompare(b.name);
  // The creator is shown only as a chip, so the others are everyone else, A to Z.
  const others = people.filter(p => p.id !== creatorId).sort(byName);
  const picked = new Set(selectedIds.filter(id => id !== creatorId));
  const pickedOthers = others.filter(p => picked.has(p.id));
  const selectedCount = new Set([creatorId, ...selectedIds]).size;
  const chips = [creator, ...pickedOthers];

  // With no search, the dropdown offers the people not yet picked; with a search, every match, picked ones checked.
  const matches = rankByName(query, others);
  const options = query.trim() === '' ? others.filter(p => !picked.has(p.id)) : matches;
  const highlighted = options.length === 0 ? -1 : Math.min(active, options.length - 1);

  useEffect(() => {
    if (open && highlighted >= 0) {
      document.getElementById(optionIdFor(listboxId, highlighted))?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [open, highlighted, listboxId]);

  const toggle = (id: string) => {
    if (picked.has(id)) {
      onChange(selectedIds.filter(x => x !== id));
    } else {
      onChange([...selectedIds.filter(x => x !== id), id]);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        setOpen(true);

        return;
      }
      if (options.length > 0) {
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setActive((highlighted + step + options.length) % options.length);
      }
    } else if (event.key === 'Enter') {
      // Enter picks a person; it never submits the dialog while the picker has focus.
      event.preventDefault();

      if (!open) {
        setOpen(true);

        return;
      }
      const option = options[highlighted];
      if (option) {
        toggle(option.id);
      }
    } else if (event.key === 'Escape' && open) {
      // Closes the dropdown only; a second Escape then closes the dialog.
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    }
  };

  const activeId = open && highlighted >= 0 ? optionIdFor(listboxId, highlighted) : undefined;

  return (
    <fieldset className="stack buxa:border-0 buxa:p-0 buxa:m-0 buxa:min-w-0">
      <legend className="buxa:text-[length:var(--fs-s)] buxa:font-semibold buxa:text-[var(--text-2)]">
        Who can see this project
      </legend>
      <span className="buxa:text-[length:var(--fs-s)] buxa:text-[var(--text-3)]">
        Admins can always see it. Search for the other people who should see it; you can change this later.
      </span>

      <div className="buxa:relative">
        <SearchField
          aria-label="Search people"
          placeholder="Search people"
          value={query}
          onChange={value => {
            setQuery(value);
            setOpen(true);
            setActive(0);
          }}
          inputProps={{
            role: 'combobox',
            'aria-expanded': open,
            'aria-controls': open ? listboxId : undefined,
            'aria-autocomplete': 'list',
            'aria-activedescendant': activeId,
            onKeyDown,
            onFocus: () => setOpen(true),
            onBlur: () => setOpen(false),
          }}
        />

        {open && (
          <ul
            id={listboxId}
            role="listbox"
            aria-label="People"
            aria-multiselectable="true"
            className="buxa:absolute buxa:left-0 buxa:right-0 buxa:top-full buxa:z-10 buxa:mt-[var(--s1)] buxa:m-0 buxa:p-[var(--s1)] buxa:list-none buxa:overflow-y-auto buxa:rounded-[10px] buxa:border buxa:border-[var(--line)] buxa:bg-[var(--surface)] buxa:shadow-[0_8px_24px_rgba(0,0,0,0.12)]"
            style={{ maxHeight: OPTION_HEIGHT * VISIBLE_ROWS + 2 * 4 }}
          >
            {options.map((person, index) => {
              const isPicked = picked.has(person.id);
              const isHighlighted = index === highlighted;

              return (
                <li
                  key={person.id}
                  id={optionIdFor(listboxId, index)}
                  role="option"
                  aria-selected={isHighlighted}
                  aria-checked={isPicked}
                  // Keeps focus in the field: the dropdown is a picker, not a place to move to.
                  onMouseDown={event => event.preventDefault()}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => toggle(person.id)}
                  className={`buxa:flex buxa:h-[36px] buxa:items-center buxa:justify-between buxa:gap-[var(--s2)] buxa:rounded-[6px] buxa:px-[10px] buxa:cursor-pointer buxa:text-[length:var(--fs-s)] buxa:text-[var(--text)] ${
                    isHighlighted ? 'buxa:bg-[var(--hover)]' : ''
                  }`}
                >
                  <span className="buxa:truncate">{person.name}</span>
                  {isPicked && <Icon name="check" size={14} />}
                </li>
              );
            })}
          </ul>
        )}
        {open && options.length === 0 && (
          <p
            className="buxa:m-0 buxa:mt-[var(--s1)] buxa:text-[length:var(--fs-s)] buxa:text-[var(--text-3)]"
            role="status"
          >
            No one matches
          </p>
        )}
      </div>

      <ul
        aria-label="Selected people"
        className="row buxa:flex-wrap buxa:list-none buxa:p-0 buxa:m-0 buxa:gap-[var(--s2)]"
      >
        {chips.map(person => {
          const isCreator = person.id === creatorId;
          const tone = avatarTone(person.id);

          return (
            <li
              key={person.id}
              className="buxa:inline-flex buxa:items-center buxa:gap-[6px] buxa:rounded-full buxa:border buxa:border-[var(--line)] buxa:py-[2px] buxa:pl-[2px] buxa:pr-[4px] buxa:text-[length:var(--fs-s)]"
            >
              <span
                data-avatar
                aria-hidden="true"
                className="buxa:inline-flex buxa:items-center buxa:justify-center buxa:w-[22px] buxa:h-[22px] buxa:rounded-full buxa:text-[11px] buxa:font-semibold"
                style={{ background: `var(--${tone}-soft)`, color: `var(--${tone}-ink)` }}
              >
                {avatarInitials(person.name)}
              </span>
              <span className="buxa:pl-[4px]">{person.name}</span>
              {isCreator ? (
                <span className="buxa:inline-flex buxa:items-center buxa:gap-1 buxa:pr-[6px] buxa:text-[var(--text-3)]">
                  <Icon name="user" size={12} /> Creator
                </span>
              ) : (
                <button
                  type="button"
                  aria-label={`Remove ${person.name}`}
                  onClick={() => toggle(person.id)}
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
        <span className="buxa:text-[length:var(--fs-s)] buxa:text-[var(--text-2)]">{selectedCount} selected</span>
        <div className="row buxa:gap-[var(--s1)]">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={matches.length === 0}
            onClick={() => onChange([...new Set([...selectedIds, ...matches.map(p => p.id)])])}
          >
            Select all
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={pickedOthers.length === 0}
            onClick={() => onChange([])}
          >
            Clear
          </Button>
        </div>
      </div>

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
