import type { Assignment, Group, Room } from '@buxa/contracts';
import { ServerActionButton } from '@/components/components/shared';
import type { AssignChoices } from './AssignDialog';
import { GroupColumn, type GroupMember } from './GroupColumn';
import { PlaceButton } from './PlaceButton';
import { StaffRow } from './StaffRow';
import { UnplacedCampers, type UnplacedPerson } from './UnplacedCampers';

export interface BoardPerson {
  id: string;
  name: string;
}

/**
 * The placement board: the campers not placed yet on the left, one column per group beside them, and the staff line under the
 * columns. Every piece is one of the reusable components (GroupColumn, UnplacedCampers, StaffRow, CapacityRing, PersonRow), so the
 * board only decides what goes where. Unassign is shown on each placed person only to people who may change placements.
 */
export function AssignBoard({
  sessionId,
  canManage,
  groups,
  rooms,
  assignments,
  unplaced,
  staff,
  choices,
}: {
  sessionId: string;
  /** True when the viewer may place or move people (classes:manage). */
  canManage: boolean;
  groups: readonly Group[];
  rooms: readonly Room[];
  assignments: readonly Assignment[];
  unplaced: readonly UnplacedPerson[];
  staff: readonly BoardPerson[];
  /** Given only to people who may place: it turns on the Place actions. */
  choices?: AssignChoices;
}) {
  const roomName = (id: string | null): string | null => (id ? (rooms.find(r => r.id === id)?.name ?? null) : null);
  const placedStaffIds = new Set(assignments.filter(a => a.role === 'staff').map(a => a.personId));
  const unplacedStaff = staff.filter(s => !placedStaffIds.has(s.id));

  return (
    <div className="placement-board">
      <UnplacedCampers people={unplaced} groups={groups} rooms={rooms} choices={choices} />
      {groups.length === 0 && (
        <p className="muted placement-board__empty">No groups yet. Use New group to add the first one.</p>
      )}
      {groups.map(group => {
        const placed = assignments.filter(a => a.groupId === group.id);
        const campers: GroupMember[] = placed
          .filter(a => a.role === 'camper')
          .map(a => ({
            id: a.personId,
            name: a.personName,
            action: canManage ? (
              <ServerActionButton
                variant="unassign"
                sessionId={sessionId}
                personId={a.personId}
                personName={a.personName}
                groupName={group.name}
              />
            ) : undefined,
          }));
        const staffNames = placed.filter(a => a.role === 'staff').map(a => a.personName);

        return (
          <GroupColumn
            key={group.id}
            group={group}
            roomName={roomName(group.lastRoomId)}
            staffNames={staffNames}
            members={campers}
          />
        );
      })}
      <StaffRow
        placed={staff.length - unplacedStaff.length}
        unplaced={unplacedStaff.length}
        names={staff.filter(s => placedStaffIds.has(s.id)).map(s => s.name)}
        action={
          choices && unplacedStaff.length > 0 ? (
            <PlaceButton choices={choices} label="Place in a group" icon="user-plus" />
          ) : undefined
        }
      />
    </div>
  );
}
