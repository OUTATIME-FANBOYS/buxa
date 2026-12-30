import Link from 'next/link';
import type { Class } from '@buxa/contracts';
import { classRegisterPath, sessionPath } from '@/config/routes';
import { toLocalDate, type ClockFormat } from '@buxa/domain';
import { Pill } from '@/components/elements';
import { Button, Icon } from '@/components/atoms';
import { RestoreDayButton } from './forms';
import { ServerActionButton } from '@/components/components/shared';
import { dayCounts, formatDayLabel, formatTimeRange } from './sessionMetrics';

/**
 * The days of one class, under its table in an attached card. Each day shows its date and times; a cancelled day carries a
 * `danger` tag and its reason. Staff open the register of a day that has come, cancel a running day on hover or keyboard focus, and restore a cancelled one; everyone else reads
 * the list. The × closes the card by returning to the session without `?days=`.
 */
export function SeriesDaysPanel({
  sessionId,
  seriesName,
  days,
  timeZone,
  clockFormat,
  canManage,
}: {
  sessionId: string;
  seriesName: string;
  days: readonly Class[];
  timeZone: string;
  clockFormat: ClockFormat;
  canManage: boolean;
}) {
  const { running, cancelled } = dayCounts(days);
  const today = toLocalDate(new Date(), timeZone);

  return (
    <section id="days" aria-labelledby="days-heading" className="days-panel">
      <header className="days-panel-head">
        <div className="stack">
          <h2 id="days-heading" className="people-subheading">
            {seriesName} · Days
          </h2>
          <div className="summary-tags">
            <Pill tone="ok" size="sm">
              {running} running
            </Pill>
            <Pill tone="neutral" size="sm" dot={false}>
              {cancelled} cancelled
            </Pill>
          </div>
        </div>
        <Link className="icon-close" href={sessionPath(sessionId)} aria-label="Close days" title="Close days">
          <Icon name="x" size={16} />
        </Link>
      </header>
      <div className="table-wrap">
        <table className="table days-table">
          <caption className="sr-only">Each day of {seriesName}, in camp time</caption>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Time</th>
              <th scope="col">Status</th>
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {days.map(day => {
              const isCancelled = day.occurrenceStatus === 'cancelled';
              const dayLabel = formatDayLabel(day.startsAt, timeZone);

              return (
                <tr key={day.id}>
                  <td>{dayLabel}</td>
                  <td>{formatTimeRange(day.startsAt, day.endsAt, timeZone, clockFormat)}</td>
                  <td>
                    {isCancelled ? (
                      <>
                        <Pill tone="crit" size="sm">
                          Cancelled
                        </Pill>
                        {day.cancelReason && <span className="muted small"> {day.cancelReason}</span>}
                      </>
                    ) : null}
                  </td>
                  <td className="day-action-cell">
                    {canManage && !isCancelled && toLocalDate(new Date(day.startsAt), timeZone) <= today && (
                      <Button
                        variant="glass"
                        size="sm"
                        href={classRegisterPath(day.id)}
                        aria-label={`Register for ${dayLabel}`}
                      >
                        Register
                      </Button>
                    )}
                    {canManage &&
                      (isCancelled ? (
                        <RestoreDayButton
                          occurrenceId={day.id}
                          sessionId={sessionId}
                          dayLabel={`${dayLabel}, ${formatTimeRange(day.startsAt, day.endsAt, timeZone, clockFormat)}`}
                        />
                      ) : (
                        <span className="day-action">
                          <ServerActionButton
                            variant="cancelDay"
                            occurrenceId={day.id}
                            sessionId={sessionId}
                            dayLabel={`${dayLabel}, ${formatTimeRange(day.startsAt, day.endsAt, timeZone, clockFormat)}`}
                          />
                        </span>
                      ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
