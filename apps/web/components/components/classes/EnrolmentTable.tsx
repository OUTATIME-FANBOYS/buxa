import { Pill } from '@/components/elements';
import { formatCampDateTime } from '@buxa/shared';
import type { ClockFormat } from '@buxa/domain';
import { CancelEnrolmentButton } from './forms';
import type { PanelRow } from './enrolmentRows';

/**
 * The enrolments panel's table: one row per camper, held place or waitlisted camper, in the order `buildPanelRows` gives. A status tag
 * says which. Withdraw is offered to staff on enrolled and waitlisted campers; a held place has no enrolment to withdraw. Contact
 * details are not part of an enrolment, so none are shown.
 */
export function EnrolmentTable({
  classId,
  rows,
  canManage,
  timeZone,
  clockFormat,
  emptyLabel,
}: {
  classId: string;
  rows: readonly PanelRow[];
  canManage: boolean;
  timeZone: string;
  clockFormat: ClockFormat;
  /** Shown in place of the rows when the filter has none. */
  emptyLabel: string;
}) {
  const columns = canManage ? 4 : 3;

  return (
    <div className="table-wrap">
      <table className="table days-table">
        <caption className="sr-only">Campers in this class, by status</caption>
        <thead>
          <tr>
            <th scope="col">Camper</th>
            <th scope="col">Status</th>
            <th scope="col">Since</th>
            {canManage && (
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={columns} className="muted">
                {emptyLabel}
              </td>
            </tr>
          )}
          {rows.map(row => (
            <tr key={row.key}>
              <td>
                {row.name}
                {row.kind === 'held' && <span className="muted small"> household hold</span>}
              </td>
              <td>
                {row.kind === 'enrolled' && (
                  <Pill tone="ok" size="sm">
                    Enrolled
                  </Pill>
                )}
                {row.kind === 'waitlisted' && (
                  <Pill tone="warn" size="sm">
                    #{row.position} Waitlisted
                  </Pill>
                )}
                {row.kind === 'held' && row.expiresAt && (
                  <Pill tone="neutral" size="sm" dot={false}>
                    Held · until {formatCampDateTime(row.expiresAt, timeZone, clockFormat)}
                  </Pill>
                )}
              </td>
              <td>{row.since ? formatCampDateTime(row.since, timeZone, clockFormat) : '—'}</td>
              {canManage && (
                <td className="day-action-cell">
                  {row.enrolmentId && (
                    <CancelEnrolmentButton classId={classId} enrolmentId={row.enrolmentId} camperName={row.name} />
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
