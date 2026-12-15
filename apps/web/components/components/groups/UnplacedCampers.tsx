'use client';

import { useState, useTransition } from 'react';
import type { Group, Room } from '@buxa/contracts';
import { matchesPersonName } from '@buxa/shared';
import { useUi } from '@buxa/middleware/providers/UiProvider';
import { applyAutoPlacementAction } from '@/actions/groups';
import { Button, Pagination, SearchField } from '@/components/atoms';
import { Pill } from '@/components/elements';
import type { AssignChoices } from './AssignDialog';
import { PlaceButton } from './PlaceButton';
import { PersonRow } from './PersonRow';
import { commonTarget, roomFor, suggestedGroup, type TargetCamper } from './placementTargets';

export interface UnplacedPerson extends TargetCamper {
  id: string;
  name: string;
}

/**
 * The campers not placed yet: a search box, a Select all line, and one row per camper with a tick box and the group the camper's age
 * suggests. Ticked campers are placed together into the group most of them suggest ("Place selected (n) → Juniors"). A camper no group
 * fits shows "No age match" and is placed by hand through the Place dialog. Every placement, one or many, runs the same server
 * checks: a refused camper is named in the message and stays unplaced.
 * `choices` is given only to people who may place; without it the rows are read-only.
 */
export function UnplacedCampers({
  people,
  groups,
  rooms,
  choices,
}: {
  people: readonly UnplacedPerson[];
  groups: readonly Group[];
  rooms: readonly Room[];
  choices?: AssignChoices;
}) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pending, startTransition] = useTransition();
  const { toast } = useUi();
  const shown = people.filter(person => matchesPersonName(person.name, query));
  const picked = people.filter(person => selected.has(person.id));
  const target = commonTarget(picked, groups);
  const placeable = target ? picked.filter(person => person.fittingGroupIds.includes(target.id)) : [];
  const targetRoom = target ? roomFor(target, rooms) : null;
  const canPlace = choices !== undefined;

  function toggle(personId: string) {
    setSelected(current => {
      const next = new Set(current);
      if (next.has(personId)) {
        next.delete(personId);
      } else {
        next.add(personId);
      }

      return next;
    });
  }

  function placeInto(campers: readonly UnplacedPerson[], group: Group) {
    const room = roomFor(group, rooms);
    if (!choices || !room) {
      return;
    }
    startTransition(async () => {
      const outcome = await applyAutoPlacementAction(
        choices.sessionId,
        campers.map(c => ({ personId: c.id, groupId: group.id, roomId: room.id })),
      );
      toast(outcome.message);
      if (outcome.ok) {
        setSelected(current => new Set([...current].filter(id => !campers.some(c => c.id === id))));
      }
    });
  }

  return (
    <section className="unplaced-panel" aria-labelledby="unplaced-heading">
      <div className="unplaced-panel__head">
        <h2 id="unplaced-heading" className="unplaced-panel__title">
          Unplaced campers
        </h2>
        <Pill tone="warn">{people.length}</Pill>
      </div>
      {people.length === 0 ? (
        <p className="muted">Every camper is placed.</p>
      ) : (
        <>
          <SearchField
            aria-label="Search campers not placed yet"
            placeholder="Search by name"
            value={query}
            onChange={setQuery}
          />
          {canPlace && (
            <div className="unplaced-panel__select">
              <button
                type="button"
                className="unplaced-panel__selectall"
                onClick={() => setSelected(new Set(shown.map(p => p.id)))}
                disabled={shown.length === 0}
              >
                Select all
              </button>
              <span className="muted">{picked.length} selected</span>
            </div>
          )}
          {shown.length === 0 ? (
            <p className="muted">No campers match.</p>
          ) : (
            <Pagination items={shown} resetKey={query} label="Pages of campers not placed yet">
              {pageItems => (
                <ul className="person-list" aria-label="Campers not placed yet">
                  {pageItems.map(person => {
                    const suggestion = suggestedGroup(person, groups);

                    return (
                      <PersonRow
                        key={person.id}
                        name={person.name}
                        leading={
                          canPlace ? (
                            <input
                              type="checkbox"
                              aria-label={`Select ${person.name}`}
                              checked={selected.has(person.id)}
                              onChange={() => toggle(person.id)}
                            />
                          ) : undefined
                        }
                        action={
                          !canPlace ? undefined : suggestion ? (
                            <button
                              type="button"
                              className="unplaced-panel__suggest"
                              disabled={pending || !roomFor(suggestion, rooms)}
                              onClick={() => placeInto([person], suggestion)}
                            >
                              → {suggestion.name}
                            </button>
                          ) : (
                            <span className="unplaced-panel__nomatch">
                              <Pill tone="warn">No age match</Pill>{' '}
                              {choices && <PlaceButton choices={choices} personId={person.id} label="Place" />}
                            </span>
                          )
                        }
                      />
                    );
                  })}
                </ul>
              )}
            </Pagination>
          )}
          {canPlace && (
            <Button
              variant="primary"
              type="button"
              className="unplaced-panel__placeselected"
              disabled={pending || placeable.length === 0 || !targetRoom}
              onClick={() => target && placeInto(placeable, target)}
            >
              {target ? `Place selected (${placeable.length}) → ${target.name}` : 'Select campers to place them'}
            </Button>
          )}
          {canPlace && target && placeable.length < picked.length && (
            <p className="muted">
              {picked.length - placeable.length} selected{' '}
              {picked.length - placeable.length === 1 ? 'camper is' : 'campers are'} too old or too young for{' '}
              {target.name}. Place {picked.length - placeable.length === 1 ? 'them' : 'each one'} with Place.
            </p>
          )}
          {canPlace && target && !targetRoom && (
            <p className="muted">{target.name} has no room. Add one on the Groups and rooms page.</p>
          )}
        </>
      )}
    </section>
  );
}
