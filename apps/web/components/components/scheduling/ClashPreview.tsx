import type { ClashCheck } from '@buxa/shared';

/*
 * What the booking form shows as the person fills it in: the units still free for the chosen time, or the bookings that would
 * clash. This is a preview. The server makes the decision when the booking is saved.
 */
export function ClashPreview({
  check,
  units,
  quantity,
  poolName,
}: {
  check: ClashCheck | null;
  units: number;
  quantity: number;
  poolName: string | null;
}) {
  if (check === null) {
    return (
      <p className="muted" aria-live="polite">
        Choose a resource, a start, an end and a number of units to see what is free.
      </p>
    );
  }

  if (!check.overCapacity) {
    return (
      <p role="status">
        {check.remaining} of {units} {units === 1 ? 'unit' : 'units'} free{poolName ? ` in ${poolName}` : ''} for this
        time.
      </p>
    );
  }

  return (
    <div role="status" className="field-error">
      <p>
        Not enough units. {check.remaining} free, and this booking needs {quantity}. It clashes with:
      </p>
      <ul>
        {check.clashing.map(booking => (
          <li key={booking.id}>{booking.label}</li>
        ))}
      </ul>
      <p className="muted">The server checks again when you save.</p>
    </div>
  );
}
