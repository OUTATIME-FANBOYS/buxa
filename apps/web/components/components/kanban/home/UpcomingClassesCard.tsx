import Link from 'next/link';
import { ROUTES } from '@/config/routes';

/** One upcoming class, already in camp time: `day` and `time` are display text. */
export interface UpcomingClassRow {
  id: string;
  className: string;
  day: string;
  time: string;
  location: string;
}

/**
 * The next classes, as a table, with See all to the Sessions page. Null means the viewer may not read classes, so the card is removed;
 * an empty list shows a short line so the page does not look broken.
 */
export function UpcomingClassesCard({ rows }: { rows: readonly UpcomingClassRow[] | null }) {
  if (rows === null) {
    return null;
  }

  return (
    <section className="panel" aria-labelledby="upcoming-classes-title">
      <div className="panel-head">
        <h2 id="upcoming-classes-title">Upcoming classes</h2>
        <Link className="link" href={ROUTES.sessions}>
          See all<span className="sr-only"> classes</span>
        </Link>
      </div>
      {rows.length === 0 ? (
        <p className="muted">No upcoming classes are scheduled.</p>
      ) : (
        <div className="home-table-scroll">
          <table className="home-table">
            <caption className="sr-only">The next {rows.length} classes, soonest first</caption>
            <thead>
              <tr>
                <th scope="col">Class</th>
                <th scope="col">When</th>
                <th scope="col">Where</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.id}>
                  <td>{row.className}</td>
                  <td>
                    {row.day} · {row.time}
                  </td>
                  <td>{row.location}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
