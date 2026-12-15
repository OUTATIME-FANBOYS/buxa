import type { ClockFormat } from '@buxa/domain';
import { formatCampDateTime, formatCampZoneLabel } from '@buxa/shared';
import type { StoredProjectSummary } from '../../../projectSummary/ProjectSummaryRepository';

/** A stored summary with its generated time already formatted in the camp's zone, so the browser's zone never changes it. */
export type ProjectSummaryView = StoredProjectSummary & { generatedLabel: string };

/** "8 Dec 2026, 14:05 AEDT": the camp's day and time, then the zone's short name. */
export function toProjectSummaryView(
  summary: StoredProjectSummary,
  clock: { timeZone: string; clockFormat: ClockFormat },
): ProjectSummaryView {
  const when = formatCampDateTime(summary.generatedAt, clock.timeZone, clock.clockFormat, { withYear: true });

  return { ...summary, generatedLabel: `${when} ${formatCampZoneLabel(summary.generatedAt, clock.timeZone)}` };
}
