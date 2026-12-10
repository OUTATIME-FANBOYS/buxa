import type { Series, Session } from '@buxa/contracts';
import { Pill, Ring } from '@/components/elements';
import { formatDateRange, sessionAges, sessionTotals, weeksBetween } from './sessionMetrics';

/**
 * The four cards above a session's classes: its dates and ages, how full it is, its waitlists, and what needs attention. The
 * attention card is shown only when a class needs something (an instructor), so a settled session reads without it.
 */
export function SessionSummary({ session, series }: { session: Session; series: readonly Series[] }) {
  const totals = sessionTotals(series);
  const ages = sessionAges(series);
  const weeks = weeksBetween(session.startsOn, session.endsOn);
  const full = totals.capacity > 0 && totals.enrolled >= totals.capacity;
  const missing = totals.withoutInstructor.length;

  return (
    <div className="session-summary" aria-label="Session summary">
      <section className="summary-card" aria-labelledby="summary-dates">
        <h3 id="summary-dates" className="summary-label">
          Dates
        </h3>
        <p className="summary-value">{formatDateRange(session.startsOn, session.endsOn)}</p>
        <div className="summary-tags">
          {weeks !== null && (
            <Pill tone="neutral" size="sm" dot={false}>
              {weeks} {weeks === 1 ? 'week' : 'weeks'}
            </Pill>
          )}
          {ages && (
            <Pill tone="neutral" size="sm" dot={false}>
              Ages {ages.min}–{ages.max}
            </Pill>
          )}
        </div>
      </section>

      <section className="summary-card" aria-labelledby="summary-enrolled">
        <h3 id="summary-enrolled" className="summary-label">
          Enrolled
        </h3>
        <div className="summary-row">
          <Ring
            value={totals.filledPercent}
            size={52}
            stroke={6}
            label=""
            tone={full ? 'ok' : 'info'}
            summary={`${Math.round(totals.filledPercent)}% of places filled`}
          />
          <div>
            <p className="summary-value">
              {totals.enrolled} of {totals.capacity}
            </p>
            <p className="muted small">places filled</p>
          </div>
        </div>
      </section>

      <section className="summary-card" aria-labelledby="summary-waitlisted">
        <h3 id="summary-waitlisted" className="summary-label">
          Waitlisted
        </h3>
        <p className="summary-value">{totals.waitlisted}</p>
        <div className="summary-tags">
          {totals.waitlistedClasses.map(name => (
            <Pill key={name} tone="warn" size="sm">
              {name}
            </Pill>
          ))}
        </div>
      </section>

      {missing > 0 && (
        <section className="summary-card summary-card-attention" aria-labelledby="summary-attention">
          <h3 id="summary-attention" className="summary-label">
            <Pill tone="warn" size="sm">
              Needs attention
            </Pill>
          </h3>
          <p className="summary-value">
            {missing} {missing === 1 ? 'class' : 'classes'}
          </p>
          <p className="muted small">{missing === 1 ? 'has' : 'have'} no instructor yet</p>
        </section>
      )}
    </div>
  );
}
