import Link from 'next/link';
import type { Series } from '@buxa/contracts';
import { sessionPath } from '@/config/routes';
import { seriesDaysLabel } from '@buxa/shared';
import { Pill, Ring } from '@/components/elements';
import { Icon } from '@/components/atoms';
import { seatFor, seatsLeft } from '@buxa/domain';
import type { InstructorChoice, SessionDates } from './forms';
import { ClassRowMenu } from './ClassRowMenu';
import { sessionAges } from './sessionMetrics';

/** The series' instructors by name, comma separated. A series with none says so. */
export const instructorNames = (series: Pick<Series, 'instructors'>): string =>
  series.instructors.length === 0 ? 'None yet' : series.instructors.map(i => i.name).join(', ');

/** The places status as a tag: "Full · 1 waitlisted", "Full", or "3 places left". */
export function placesLabel(series: Pick<Series, 'capacity' | 'seatsTaken' | 'waitlisted'>): {
  label: string;
  tone: 'ok' | 'warn';
} {
  if (seatFor(series.capacity, series.seatsTaken).kind === 'full') {
    return { label: series.waitlisted > 0 ? `Full · ${series.waitlisted} waitlisted` : 'Full', tone: 'ok' };
  }
  const left = seatsLeft(series.capacity, series.seatsTaken);

  return { label: `${left} ${left === 1 ? 'place' : 'places'} left`, tone: 'ok' };
}

/**
 * The class series of one session, one row each: name, schedule, location, instructor, capacity (a ring, the count and the places
 * status), and a ⋯ menu. The name is the row's link: clicking anywhere on the row opens its days. Edit and Delete stay as icon buttons
 * beside the menu. The session's ages appear once in its summary; a class whose ages differ shows them under its name.
 */
export function ClassesTable({
  sessionId,
  sessionName,
  sessionDates,
  series,
  selectedId,
  daysId,
  canManage,
  canEdit,
  instructors,
}: {
  sessionId: string;
  sessionName: string;
  sessionDates?: SessionDates;
  series: readonly Series[];
  /** The anchor day of the series whose enrolments are open, if any: its row is selected too. */
  selectedId: string | null;
  /** The series whose days are open, if any. */
  daysId: string | null;
  canManage: boolean;
  /** Who may open a series' edit form: staff and above (all fields), or a teacher on the series (the name only). */
  canEdit: boolean;
  instructors: readonly InstructorChoice[];
}) {
  const sessionAgeRange = sessionAges(series);
  const sessionHref = sessionPath(sessionId);

  return (
    <div className="table-wrap">
      <table className="table classes-table">
        <caption className="sr-only">Classes in this session, one row per class series, in camp time</caption>
        <thead>
          <tr>
            <th scope="col">Class</th>
            <th scope="col">Schedule</th>
            <th scope="col">Location</th>
            <th scope="col">Instructor</th>
            <th scope="col">Capacity</th>
            <th scope="col">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {series.map(s => {
            const daysOpen = s.id === daysId;
            const enrolmentsOpen = s.anchorClassId === selectedId;
            const rowSelected = daysOpen || enrolmentsOpen;
            const places = placesLabel(s);
            const full = seatFor(s.capacity, s.seatsTaken).kind === 'full';
            const percent = s.capacity === 0 ? 0 : (s.seatsTaken / s.capacity) * 100;
            const ownAges =
              sessionAgeRange &&
              (s.ageRange.minAge !== sessionAgeRange.min || s.ageRange.maxAge !== sessionAgeRange.max);
            const daysHref = `${sessionHref}?days=${encodeURIComponent(s.id)}#days`;

            return (
              <tr key={s.id} className={rowSelected ? 'is-selected' : undefined}>
                <td className="class-name-cell">
                  <Link className="class-name-link" href={daysHref} aria-current={daysOpen ? 'true' : undefined}>
                    {s.name}
                    {rowSelected && <Icon name="right" size={14} />}
                  </Link>
                  {ownAges && (
                    <Pill tone="neutral" size="sm" dot={false}>
                      Ages {s.ageRange.minAge} to {s.ageRange.maxAge}
                    </Pill>
                  )}
                </td>
                <td>
                  <span>{seriesDaysLabel(s.weekdays)}</span>
                  <span className="muted small block">
                    {s.startTime}–{s.endTime}
                  </span>
                </td>
                <td>{s.location}</td>
                <td className="instructor-cell">
                  {s.instructors.length === 0 ? (
                    <>
                      <Pill tone="warn" size="sm">
                        No teacher
                      </Pill>
                    </>
                  ) : (
                    instructorNames(s)
                  )}
                </td>
                <td>
                  <div className="capacity-cell">
                    <Ring
                      value={percent}
                      size={36}
                      stroke={5}
                      label=""
                      showPercent={false}
                      tone={full ? 'ok' : 'info'}
                      summary={`${Math.round(percent)}% full`}
                    />
                    <div className="capacity-text">
                      <span>
                        {s.seatsTaken} of {s.capacity}
                      </span>
                      <Pill tone={places.tone} size="sm">
                        {places.label}
                      </Pill>
                    </div>
                  </div>
                </td>
                <td>
                  <div className="classes-row-actions">
                    <ClassRowMenu
                      series={s}
                      sessionId={sessionId}
                      sessionName={sessionName}
                      sessionDates={sessionDates}
                      instructors={instructors}
                      canManage={canManage}
                      canEdit={canEdit}
                    />
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
