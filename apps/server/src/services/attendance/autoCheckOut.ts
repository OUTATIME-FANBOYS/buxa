import { autoCheckOutAt } from '@buxa/domain';
import type { AttendanceRepository, CamperCamp, AutoCheckOut } from '../../attendance/AttendanceRepository';

/** What one run of the scheduled check-out did: how many camps it visited and how many camper visits it closed. */
export interface CamperCheckOutSweep {
  camps: number;
  closed: number;
}

type AutoCheckOutRepository = Pick<
  AttendanceRepository,
  'campsWithOpenCamperVisits' | 'openCamperVisits' | 'closeAutomatically'
>;

/**
 * Closes the camp's open camper visits that are due at `now`: those whose camp-local 23:00 (on the day they started) has passed.
 * Each closes at that 23:00, or at its own check-in when it started after 23:00. Staff and other visits are never touched. Running
 * it again closes nothing more, because a closed visit is no longer open. Returns how many visits closed in this run.
 */
export async function closeCamperVisitsAt(
  repo: Pick<AutoCheckOutRepository, 'openCamperVisits' | 'closeAutomatically'>,
  camp: CamperCamp,
  now: Date,
): Promise<number> {
  const open = await repo.openCamperVisits(camp.userId, camp.orgId);
  const closures: AutoCheckOut[] = [];
  for (const visit of open) {
    const at = autoCheckOutAt(new Date(visit.checkedInAt), now, camp.timezone);
    if (at !== null) {
      closures.push({ visitId: visit.id, personId: visit.personId, checkedOutAt: at.toISOString() });
    }
  }
  if (closures.length === 0) {
    return 0;
  }

  return repo.closeAutomatically(camp.userId, camp.orgId, closures);
}

/** The scheduled check-out for every camp that has open camper visits. */
export async function closeCamperVisitsEverywhere(
  repo: AutoCheckOutRepository,
  now: Date,
): Promise<CamperCheckOutSweep> {
  const camps = await repo.campsWithOpenCamperVisits();
  let closed = 0;
  for (const camp of camps) {
    closed += await closeCamperVisitsAt(repo, camp, now);
  }

  return { camps: camps.length, closed };
}
