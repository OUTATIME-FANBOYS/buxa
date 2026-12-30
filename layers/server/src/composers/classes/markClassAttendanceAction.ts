'use server';

import { revalidatePath } from 'next/cache';
import { MarkClassAttendanceInputSchema } from '@buxa/contracts';
import { classRegisterPath } from '@buxa/shared/config/routes';
import { failure, success, type ActionState } from '@buxa/shared';
import { getRuntime } from '../../shared/runtime';
import { markClassAttendance } from '../../classes/PgClassRegister';
import { currentActor } from '../common/camp';
import { expectedFailure, gone, NO_CAMP } from '../common/failures';

/** Marks campers on a class register. Needs class_attendance:record; the rules on who and when are in PgClassRegister. */
export async function markClassAttendanceAction(input: unknown): Promise<ActionState> {
  const parsed = MarkClassAttendanceInputSchema.safeParse(input);
  if (!parsed.success) {
    return gone('class day');
  }
  const actor = await currentActor();
  if (!actor) {
    return failure(NO_CAMP);
  }
  try {
    await markClassAttendance(getRuntime().pool, actor, parsed.data);
  } catch (error) {
    return expectedFailure(error, 'Could not save the register.');
  }
  revalidatePath(classRegisterPath(parsed.data.meetingId));

  return success();
}
