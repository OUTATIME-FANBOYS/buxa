import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can } from '@buxa/domain';
import { groupsPath } from '@buxa/shared/config/routes';
import { Empty, PageHeader } from '@/components/components';
import { Button } from '@/components/atoms';
import { AssignBoard, AutoPlaceButton, GroupDialog, SetUpGroupsButton } from '@/components/components/groups';
import { currentActor, loadSessionGroups } from '@buxa/server/composers/index.server';
import { SessionNav } from './SessionNav';

/**
 * A session's placement page: the campers not placed yet, one column per group with its room and ring, and the staff line. Staff and
 * above can place people and add groups; a viewer sees the board only. Every rule (capacity, age, ratio, room use) runs on the server
 * when a person is placed, and a refusal is shown in the dialog or the message line.
 */
export async function PlacementPage({ sessionId }: { sessionId: string }) {
  const actor = await currentActor();
  if (!actor) {
    notFound();
  }
  const loaded = await loadSessionGroups(actor, sessionId, { fittingGroups: true });
  if (!loaded.ok) {
    if (loaded.reason === 'not-found') {
      notFound();
    }

    return (
      <div className="page">
        <Empty icon="alert" title="You cannot see this session" body="Ask an admin if you need access." />
      </div>
    );
  }

  const { session, groups, rooms, assignments, campers, staff } = loaded.value;
  const canManage = can(actor, 'classes:manage');
  const placed = new Set(assignments.map(a => a.personId));
  const unplaced = campers.filter(c => !placed.has(c.id));
  const needsGroupsAndRooms = groups.length === 0 || rooms.length === 0;
  const choices = { sessionId: session.id, campers, staff, groups, rooms };

  const actions = canManage ? (
    <>
      {/* A client Button rendered as a link: a server component cannot call buttonClassName, which lives in a client module. */}
      <Button variant="glass" size="sm" iconOnly href={groupsPath(session.id)} aria-label="Groups and rooms">
        ···
      </Button>
      <GroupDialog sessionId={session.id} />
      {unplaced.length > 0 && (
        <AutoPlaceButton
          sessionId={session.id}
          campers={unplaced}
          groups={groups}
          label={`Auto-place ${unplaced.length} ${unplaced.length === 1 ? 'camper' : 'campers'}`}
          variant="primary"
        />
      )}
    </>
  ) : undefined;

  return (
    <div className="page">
      <SessionNav sessionId={session.id} sessionName={session.name} current="placement" />
      <PageHeader title="Placement" subtitle={`${session.name} · who is in which group and room`} actions={actions} />
      {!canManage && <p className="muted">Only staff can place or move people.</p>}
      {groups.length === 0 && canManage && (
        <SetUpGroupsButton sessionId={session.id} roomNames={rooms.map(room => room.name)} />
      )}
      {needsGroupsAndRooms && canManage && (
        <p className="muted">
          Set up at least one group and one room first on the{' '}
          <Link className="link" href={groupsPath(session.id)}>
            Groups and rooms page
          </Link>
          .
        </p>
      )}
      <AssignBoard
        sessionId={session.id}
        canManage={canManage}
        groups={groups}
        rooms={rooms}
        assignments={assignments}
        unplaced={unplaced}
        staff={staff}
        choices={canManage ? choices : undefined}
      />
    </div>
  );
}
