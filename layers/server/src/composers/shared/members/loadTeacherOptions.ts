import { authorize, MEMBER_OPTIONS, type Actor, type MemberOption } from '@buxa/domain';
import type { Member } from '@buxa/contracts';
import { getRuntime } from '../../../shared/runtime';

/** One teacher option the viewer may change, for one instructor, and whether it is on now. */
export interface TeacherOptionState {
  userId: string;
  option: MemberOption;
  on: boolean;
}

/**
 * Every teacher option the actor may change, for each instructor in the instructor view (members:set_options, per target and option).
 * A pair the actor may not change is left out, so the page shows a switch only where the server would accept the change.
 */
export async function loadTeacherOptions(actor: Actor, members: readonly Member[]): Promise<TeacherOptionState[]> {
  const editable = members.flatMap(m =>
    MEMBER_OPTIONS.filter(
      option =>
        authorize(actor, 'members:set_options', {
          orgId: actor.orgId,
          target: { userId: m.id, role: m.role, instructor: m.instructor },
          option,
        }).allow,
    ).map(option => ({ userId: m.id, option })),
  );
  if (editable.length === 0) {
    return [];
  }
  const on = new Set(
    (await getRuntime().repositories.users.memberOptionsIn(actor.userId, actor.orgId)).map(
      o => `${o.userId}|${o.option}`,
    ),
  );

  return editable.map(pair => ({ ...pair, on: on.has(`${pair.userId}|${pair.option}`) }));
}
