import type { DailySummary, DailySummaryRow } from '@buxa/shared';

/** A camp day as a short label, for example "Fri 3 Jul". The day is a calendar date, so it is formatted in UTC to avoid a shift. */
const dayLabel = (day: string): string =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

const averageText = (row: DailySummaryRow): string => (row.averageMinutes === null ? '—' : `${row.averageMinutes} min`);

/**
 * The daily summary for the chosen days: one row per camp day, then the arrivals by hour as a small table (one column per day).
 * Days and hours are in camp time, the same as the log's day grouping. The counts are plain numbers, so the table reads without a chart.
 */
export function DailySummaryTable({ summary }: { summary: DailySummary }) {
  return (
    <section className="daily-summary" aria-labelledby="daily-summary-title">
      <h2 id="daily-summary-title">Daily summary</h2>
      <p className="muted">
        One row per camp day, in camp time. Average time on site is for the visits that closed that day.
      </p>
      <div className="table-wrap">
        <table className="table">
          <caption className="sr-only">Daily summary of camp attendance</caption>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">On site at day end</th>
              <th scope="col">Campers in</th>
              <th scope="col">Staff in</th>
              <th scope="col">Arrivals</th>
              <th scope="col">Average time on site</th>
            </tr>
          </thead>
          <tbody>
            {summary.days.map(row => (
              <tr key={row.day}>
                <th scope="row">{dayLabel(row.day)}</th>
                <td className="num">{row.onSiteAtEnd}</td>
                <td className="num">{row.campers}</td>
                <td className="num">{row.staff}</td>
                <td className="num">{row.arrivals}</td>
                <td className="num">{averageText(row)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {summary.arrivalsByHour.length > 0 && (
        <>
          <h3>Arrivals by hour</h3>
          <div className="table-wrap">
            <table className="table">
              <caption className="sr-only">Arrivals in each hour of the camp day, by day</caption>
              <thead>
                <tr>
                  <th scope="col">Hour</th>
                  {summary.days.map(row => (
                    <th key={row.day} scope="col">
                      {dayLabel(row.day)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {summary.arrivalsByHour.map(line => (
                  <tr key={line.hour}>
                    <th scope="row">{`${String(line.hour).padStart(2, '0')}:00`}</th>
                    {line.counts.map((count, index) => (
                      <td key={summary.days[index]?.day ?? index} className="num">
                        {count}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
