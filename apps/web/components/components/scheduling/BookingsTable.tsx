import { Empty } from '@/components/components/shared';

/** One booking as the list shows it. Times are already in the camp's time zone. */
export interface BookingRow {
  id: string;
  resource: string;
  starts: string;
  ends: string;
  units: number;
  forName: string;
  reason: string | null;
}

/** The bookings in the range, soonest first. A booking that broke a rule shows the reason it was saved with. */
export function BookingsTable({ rows }: { rows: readonly BookingRow[] }) {
  if (rows.length === 0) {
    return <Empty icon="calendar-days" title="No bookings in these dates" body="Book a resource with the form." />;
  }

  return (
    <div className="table-wrap">
      <table className="table">
        <caption className="sr-only">Bookings in the dates shown</caption>
        <thead>
          <tr>
            <th scope="col">Resource</th>
            <th scope="col">Starts</th>
            <th scope="col">Ends</th>
            <th scope="col">Units</th>
            <th scope="col">For</th>
            <th scope="col">Reason</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.id}>
              <td>{row.resource}</td>
              <td>{row.starts}</td>
              <td>{row.ends}</td>
              <td>{row.units}</td>
              <td>{row.forName}</td>
              <td>{row.reason ?? <span className="muted">None</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
