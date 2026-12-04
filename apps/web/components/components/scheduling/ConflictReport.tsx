import { Empty } from '@/components/components/shared';

/** One clash as the report shows it: the resource or the person, the span, what it needs, and the bookings in it. */
export interface ConflictItem {
  key: string;
  name: string;
  from: string;
  to: string;
  detail: string;
  bookings: string[];
}

/**
 * The clashes for a date range, grouped by resource and by staff member. Read only. Each group is a table, so a screen reader hears
 * the span, the detail and the bookings in order.
 */
export function ConflictReport({
  byResource,
  byStaff,
  rangeLabel,
}: {
  byResource: readonly ConflictItem[];
  byStaff: readonly ConflictItem[];
  rangeLabel: string;
}) {
  if (byResource.length === 0 && byStaff.length === 0) {
    return <Empty icon="check" title="No clashes" body={`Nothing clashes ${rangeLabel}.`} />;
  }

  return (
    <div className="conflict-report">
      <ConflictGroup title="By resource" caption="Clashes by resource" items={byResource} nameHeading="Resource" />
      <ConflictGroup
        title="By staff member"
        caption="Clashes by staff member"
        items={byStaff}
        nameHeading="Staff member"
      />
    </div>
  );
}

function ConflictGroup({
  title,
  caption,
  items,
  nameHeading,
}: {
  title: string;
  caption: string;
  items: readonly ConflictItem[];
  nameHeading: string;
}) {
  return (
    <section aria-labelledby={`conflicts-${title.replace(/\s+/g, '-').toLowerCase()}`}>
      <h2 id={`conflicts-${title.replace(/\s+/g, '-').toLowerCase()}`}>{title}</h2>
      {items.length === 0 ? (
        <p className="muted">No clashes in this group.</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <caption className="sr-only">{caption}</caption>
            <thead>
              <tr>
                <th scope="col">{nameHeading}</th>
                <th scope="col">From</th>
                <th scope="col">To</th>
                <th scope="col">What clashes</th>
                <th scope="col">Bookings</th>
              </tr>
            </thead>
            <tbody>
              {items.map(item => (
                <tr key={item.key}>
                  <td>{item.name}</td>
                  <td>{item.from}</td>
                  <td>{item.to}</td>
                  <td>{item.detail}</td>
                  <td>{item.bookings.join('; ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
