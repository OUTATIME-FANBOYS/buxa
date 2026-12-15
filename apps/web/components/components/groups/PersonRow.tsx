import type { ReactNode } from 'react';

/**
 * One person in a list, with an optional line of detail under the name and an optional action at the end (a menu, a button).
 * The placement board uses it for the people in a group and for the campers not placed yet, so the rows line up everywhere.
 */
export function PersonRow({
  name,
  detail,
  action,
  leading,
}: {
  name: string;
  detail?: ReactNode;
  action?: ReactNode;
  /** Something before the name, such as a selection checkbox. */
  leading?: ReactNode;
}) {
  return (
    <li className="person-row">
      {leading && <span className="person-row__leading">{leading}</span>}
      <span className="person-row__text">
        <span className="person-row__name">{name}</span>
        {detail && <span className="person-row__detail">{detail}</span>}
      </span>
      {action && <span className="person-row__action">{action}</span>}
    </li>
  );
}
