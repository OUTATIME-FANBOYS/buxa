'use server';

import { currentActor } from '../people/camp';
import { loadConflictReport, type ConflictReportResult } from './loadScheduling';

/** The clashes for a date range, by pool and by staff member. The service checks scheduling:read. Empty when no camp is chosen. */
export async function conflictReportAction(range: unknown): Promise<ConflictReportResult | null> {
  const actor = await currentActor();

  return actor ? loadConflictReport(actor, range) : null;
}
