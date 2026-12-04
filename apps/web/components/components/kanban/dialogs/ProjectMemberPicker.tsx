'use client';

import { Checkbox, Icon } from '@/components/atoms';

/*
 * Picks who can see a project (docs/phases/05-staff-board.md, decisions 5 and 6). Only people already in the camp are listed: an outside
 * person needs the person and login split first (docs/adr/0003, decision 2), so there is no field for an email address here.
 * The creator is always a member: they are preselected and locked, so they cannot be taken off the project they are making.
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
  const listed = people.some(p => p.id === creatorId) ? people : [{ id: creatorId, name: 'You' }, ...people];
  const selected = new Set([creatorId, ...selectedIds]);

  return (
    <fieldset className="stack buxa:border-0 buxa:p-0 buxa:m-0 buxa:min-w-0">
      <legend className="buxa:text-[length:var(--fs-s)] buxa:font-semibold buxa:text-[var(--text-2)]">
        Who can see this project
      </legend>
      <span className="buxa:text-[length:var(--fs-s)] buxa:text-[var(--text-3)]">
        Admins and owners can always see it. Pick the other people who should see it; you can change this later.
      </span>
      <ul className="stack buxa:list-none buxa:p-0 buxa:m-0">
        {listed.map(person => {
          const isCreator = person.id === creatorId;

          return (
            <li key={person.id}>
              <Checkbox
                isSelected={selected.has(person.id)}
                isDisabled={isCreator}
                onChange={on =>
                  onChange(
                    on
                      ? [...selectedIds.filter(id => id !== person.id), person.id]
                      : selectedIds.filter(id => id !== person.id),
                  )
                }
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
    </fieldset>
  );
}
