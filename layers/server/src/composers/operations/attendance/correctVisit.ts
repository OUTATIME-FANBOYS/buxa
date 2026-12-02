'use server';

import { CorrectVisitInputSchema } from '@buxa/contracts';
import { getRuntime } from '../../../shared/runtime';
import type { CorrectVisitResult } from '../../../attendance/AttendanceService';
import { runAttendanceAction } from './runAction';
import type { ActionOutcome } from '@buxa/shared';

/**
 * An admin corrects a closed visit's times, with a written reason. Staff are refused (403, an outcome of `forbidden`); a visit that
 * cannot be corrected comes back as a refusal result, with the reason.
 */
export async function correctVisitAction(input: unknown): Promise<ActionOutcome<CorrectVisitResult>> {
  return runAttendanceAction(CorrectVisitInputSchema, input, (actor, data) =>
    getRuntime().services.attendance.correctVisit(actor, data),
  );
}
