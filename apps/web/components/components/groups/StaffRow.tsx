import type { ReactNode } from 'react';
import { Pill } from '@/components/elements';

/**
 * The staff line under the group columns: how many staff are placed and how many are not, the names of the placed ones, and the
 * action that places the rest. Staff are placed with the same Place dialog as campers, so the action is passed in, not built here.
 */
export function StaffRow({
  placed,
  unplaced,
  names,
  action,
}: {
  placed: number;
  unplaced: number;
  names: readonly string[];
  action?: ReactNode;
}) {
  return (
    <section className="staff-row" aria-label="Staff">
      <h2 className="staff-row__title">Staff</h2>
      <Pill tone="ok">{placed} placed</Pill>
      {unplaced > 0 && <Pill tone="warn">{unplaced} unplaced</Pill>}
      {names.length > 0 && <span className="staff-row__names muted">{names.join(', ')}</span>}
      {action && <span className="staff-row__action">{action}</span>}
    </section>
  );
}
