import Link from 'next/link';
import type { Enrolment, Series } from '@buxa/contracts';
import { seatFor, seatsLeft, type ClockFormat } from '@buxa/domain';
import { sessionPath } from '@/config/routes';
import { Pill } from '@/components/elements';
import { Icon } from '@/components/atoms';
import { EnrolCamperButton } from './forms';
import { WaitlistBanner } from './WaitlistBanner';
import { EnrolmentTable } from './EnrolmentTable';
import {
  ENROLMENT_FILTER_LABELS,
  ENROLMENT_FILTERS,
  buildPanelRows,
  filterCounts,
  filterPanelRows,
  waitlistBanner,
  type EnrolmentFilter,
  type HeldPlace,
} from './enrolmentRows';

const EMPTY_LABEL: Record<EnrolmentFilter, string> = {
  all: 'Nobody is enrolled yet.',
  enrolled: 'Nobody is enrolled yet.',
  waitlisted: 'No campers on the waitlist.',
  held: 'No place is held right now.',
};

/**
 * The open class's enrolments, in an attached card under the table. The header tags say how the class stands; the actions add a
 * camper or the waitlist (staff). A banner names the first waitlisted camper when a place is free. The filter keeps the table to one
 * kind of place, and it lives in the URL (`&filter=`) so the view can be linked. Holds are shown only when the viewer may see them.
 */
export function EnrolmentsPanel({
  sessionId,
  series,
  enrolments,
  holds,
  filter,
  campers,
  canManage,
  canOverride,
  timeZone,
  clockFormat,
}: {
  sessionId: string;
  series: Series;
  enrolments: readonly Enrolment[];
  /** Null when the viewer may not see the holds. */
  holds: readonly HeldPlace[] | null;
  filter: EnrolmentFilter;
  campers: readonly { id: string; name: string }[];
  canManage: boolean;
  canOverride: boolean;
  timeZone: string;
  clockFormat: ClockFormat;
}) {
  const rows = buildPanelRows(enrolments, holds ?? []);
  const counts = filterCounts(rows);
  const seats = seatFor(series.capacity, series.seatsTaken);
  const free = seatsLeft(series.capacity, series.seatsTaken);
  const banner = canManage ? waitlistBanner(free, rows) : null;
  const panelHref = (f: EnrolmentFilter) =>
    `${sessionPath(sessionId)}?class=${encodeURIComponent(series.anchorClassId)}&filter=${f}#enrolments`;

  return (
    <section id="enrolments" aria-labelledby="enrolments-heading" className="days-panel">
      <header className="days-panel-head">
        <div className="stack">
          <h2 id="enrolments-heading" className="people-subheading">
            {series.name} · Enrolments
          </h2>
          <div className="summary-tags">
            <Pill tone="ok" size="sm">
              {counts.enrolled} enrolled
            </Pill>
            {counts.waitlisted > 0 && (
              <Pill tone="warn" size="sm">
                {counts.waitlisted} waitlisted
              </Pill>
            )}
            {seats.kind === 'full' ? (
              <Pill tone="ok" size="sm">
                Full
              </Pill>
            ) : (
              <Pill tone="neutral" size="sm" dot={false}>
                {free} {free === 1 ? 'place' : 'places'} left
              </Pill>
            )}
          </div>
        </div>
        <div className="panel-actions">
          {canManage && seats.kind !== 'full' && (
            <EnrolCamperButton
              mode="enrol"
              classId={series.anchorClassId}
              className={series.name}
              campers={campers}
              canOverride={canOverride}
            />
          )}
          {canManage && (
            <EnrolCamperButton
              mode="waitlist"
              classId={series.anchorClassId}
              className={series.name}
              campers={campers}
              canOverride={canOverride}
            />
          )}
          <Link
            className="icon-close"
            href={sessionPath(sessionId)}
            aria-label="Close enrolments"
            title="Close enrolments"
          >
            <Icon name="x" size={16} />
          </Link>
        </div>
      </header>

      {banner && (
        <WaitlistBanner sessionId={sessionId} classId={series.anchorClassId} free={banner.free} first={banner.first} />
      )}

      <nav aria-label="Filter campers" className="segmented enrol-filter">
        {ENROLMENT_FILTERS.map(f => {
          const active = f === filter;

          return (
            <Link key={f} href={panelHref(f)} aria-current={active ? 'true' : undefined} className={active ? 'on' : ''}>
              {ENROLMENT_FILTER_LABELS[f]} {counts[f]}
            </Link>
          );
        })}
      </nav>

      <EnrolmentTable
        classId={series.anchorClassId}
        rows={filterPanelRows(rows, filter)}
        canManage={canManage}
        timeZone={timeZone}
        clockFormat={clockFormat}
        emptyLabel={EMPTY_LABEL[filter]}
      />
    </section>
  );
}
