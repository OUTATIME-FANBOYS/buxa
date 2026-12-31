import 'server-only';
import { isUuid, type Actor } from '@buxa/domain';
import { getRuntime } from '../../shared/runtime';
import { notFound } from '../../shared/http/errors';
import { classRegister, type ClassRegister } from '../../classes/PgClassRegister';
import { guarded, type Loaded } from '../common/loaded';

/** One class day's register, for someone who may mark it (staff and above, or the class's instructor). */
export async function loadClassRegister(actor: Actor, meetingId: string): Promise<Loaded<ClassRegister>> {
  return guarded(async () => {
    if (!isUuid(meetingId)) {
      throw notFound('That class day does not exist.');
    }

    return classRegister(getRuntime().pool, actor, meetingId);
  });
}
