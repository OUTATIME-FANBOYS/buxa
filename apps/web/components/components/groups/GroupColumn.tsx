'use client';

import { useState, type ReactNode } from 'react';
import type { Group } from '@buxa/contracts';
import { Pill } from '@/components/elements';
import { CapacityRing } from './CapacityRing';
import { PersonRow } from './PersonRow';
import { ageText, ratioText } from './GroupsTable';

export interface GroupMember {
  id: string;
  name: string;
  /** The row's action, such as an unassign button. Omitted for people who may not be moved. */
  action?: ReactNode;
}

/** The staff ratio as a pill: neutral with no ratio, red when over it, amber with no staff, green otherwise. */
function ratioPill(group: Pick<Group, 'ratioCampers' | 'campers' | 'staff'>) {
  if (group.ratioCampers === null) {
    return <Pill tone="neutral">No ratio</Pill>;
  }
  if (group.staff === 0) {
    return group.campers > 0 ? (
      <Pill tone="warn">No staff</Pill>
    ) : (
      <Pill tone="neutral">{ratioText(group)} staff ratio</Pill>
    );
  }
  const within = group.campers <= group.ratioCampers * group.staff;

  return <Pill tone={within ? 'ok' : 'crit'}>{ratioText(group)} staff ratio</Pill>;
}

/**
 * One group on the placement board: its name, ages, room, a ring for how full it is, its staff ratio, and the campers placed in it.
 * It shows the first few campers and opens the rest on request. An empty group shows where a camper can be dropped. Used for every
 * group, so every column reads the same.
 */
export function GroupColumn({
  group,
  roomName,
  roomAction,
  staffNames,
  members,
  previewCount = 3,
}: {
  group: Group;
  /** The room this group places into, or null when it has none yet. */
  roomName: string | null;
  /** A control beside the room name, such as the pencil that changes it. */
  roomAction?: ReactNode;
  staffNames: readonly string[];
  members: readonly GroupMember[];
  previewCount?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? members : members.slice(0, previewCount);
  const hidden = members.length - shown.length;
  const headingId = `group-${group.id}`;

  return (
    <section className="group-column" aria-labelledby={headingId}>
      <div className="group-column__head">
        <div className="group-column__title">
          <h2 id={headingId} className="group-column__name">
            {group.name}
          </h2>
          <Pill tone="neutral">{ageText(group)}</Pill>
        </div>
        <CapacityRing
          filled={group.campers}
          total={group.capacity}
          label={`${group.campers} of ${group.capacity} places filled`}
        />
      </div>
      <div className="group-column__room">
        {roomName ? <Pill tone="brand">{roomName}</Pill> : <span className="muted">No room yet</span>}
        {roomAction}
      </div>
      <p className="group-column__count">
        <strong>
          {group.campers} of {group.capacity}
        </strong>{' '}
        campers {ratioPill(group)}
      </p>
      {staffNames.length > 0 && <p className="group-column__staff muted">{staffNames.join(', ')}</p>}
      {members.length === 0 ? (
        <p className="group-column__empty muted">Drop campers here, or select campers on the left and use Place.</p>
      ) : (
        <>
          <ul className="person-list" aria-label={`Campers in ${group.name}`}>
            {shown.map(member => (
              <PersonRow key={member.id} name={member.name} action={member.action} />
            ))}
          </ul>
          {hidden > 0 && (
            <button type="button" className="group-column__more" onClick={() => setExpanded(true)}>
              +{hidden} more
            </button>
          )}
        </>
      )}
    </section>
  );
}
