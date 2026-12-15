import type { AutoPlaceReason, AutoPlacementRow } from '@buxa/shared';
import { Button } from '@/components/atoms';
import { Pill } from '@/components/elements';

/** One reason an auto-place cannot place anyone yet: its heading, what it means, and the action that fixes it. */
interface ReasonCopy {
  title: string;
  body: string;
  action: string | null;
}

const COPY: Record<AutoPlaceReason, ReasonCopy> = {
  'no-group': {
    title: "Are outside every group's ages",
    body: 'No group takes their age. Set up a group whose ages they fit.',
    action: 'Set up groups',
  },
  age: {
    title: "Are outside every group's ages",
    body: 'No group takes their age. Set up a group whose ages they fit.',
    action: 'Set up groups',
  },
  ratio: {
    title: 'Would fit, but no staff yet',
    body: 'The group has no staff for its ratio. Add a staff member, or place with an override reason.',
    action: 'Add staff',
  },
  'no-room': {
    title: 'No space left',
    body: 'No room has space for them.',
    action: 'Open groups and rooms',
  },
  space: {
    title: 'No space left',
    body: 'The groups they fit are full.',
    action: 'Open groups and rooms',
  },
  room: {
    title: 'No space left',
    body: 'The room they would use is full.',
    action: 'Open groups and rooms',
  },
  other: {
    title: 'Cannot be placed',
    body: 'A check on the suggested place failed.',
    action: null,
  },
};

/**
 * Shown when no camper can be auto-placed: one card per reason with how many campers it covers, what it means, and the action that
 * fixes it, then the names behind each count. One card per reason, not one per camper, so a long list stays readable.
 */
export function NothingFits({ rows, groupsHref }: { rows: readonly AutoPlacementRow[]; groupsHref: string }) {
  const byReason = new Map<AutoPlaceReason, AutoPlacementRow[]>();
  for (const row of rows) {
    const reason: AutoPlaceReason = row.reason ?? 'other';
    byReason.set(reason, [...(byReason.get(reason) ?? []), row]);
  }

  return (
    <div className="nothing-fits">
      {[...byReason.entries()].map(([reason, people]) => {
        const copy = COPY[reason];

        return (
          <section key={reason} className="nothing-fits__card">
            <div className="nothing-fits__head">
              <Pill tone="warn">
                {people.length} {people.length === 1 ? 'camper' : 'campers'}
              </Pill>
              <strong>{copy.title}</strong>
            </div>
            <p className="nothing-fits__body">{copy.body}</p>
            {copy.action !== null && (
              <div>
                <Button variant="secondary" size="sm" type="button" href={groupsHref}>
                  {copy.action}
                </Button>
              </div>
            )}
            <details className="nothing-fits__names">
              <summary>
                Show the {people.length} {people.length === 1 ? 'camper' : 'campers'}
              </summary>
              <ul>
                {people.map(person => (
                  <li key={person.personId}>{person.name}</li>
                ))}
              </ul>
            </details>
          </section>
        );
      })}
      <p className="muted nothing-fits__note">
        One reason per card, not one card per camper. Fix it, then run Auto-place again.
      </p>
    </div>
  );
}
