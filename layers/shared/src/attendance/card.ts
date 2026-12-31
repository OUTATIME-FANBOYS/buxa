import type { PersonSummary } from '@buxa/contracts';
import type { OnSiteEntry, PickupOption } from './types';
import type { ScanResult } from './types';

/** What a check-out of someone on site needs: whether they are a child (null when the viewer cannot tell) and who may collect them. */
export interface CheckOutChoices {
  isMinor: boolean | null;
  pickupOptions: PickupOption[];
}

/**
 * A person as the check-in screen shows them: who, and since when they are on site (null when not). `checkOut` is set only for a
 * person on site, so the screen can offer Check out without another lookup.
 */
export interface PersonCard {
  person: PersonSummary;
  onSiteSince: string | null;
  checkOut?: CheckOutChoices;
  /** The household, from a name search by someone who may see child details; null when there is none. Absent otherwise. */
  family?: CardFamily | null;
  /** A camper who has not signed the camp's newest waiver. The desk warns; it does not block. */
  waiverUnsigned?: boolean;
}

/** A person's household at the desk: its name, and the other campers in it. */
export interface CardFamily {
  name: string;
  campers: { id: string; givenName: string; familyName: string }[];
}

/** Answer to "what is this code or name?": one neutral unknown, or a person. */
export type Lookup = { kind: 'unknown' } | { kind: 'person'; card: PersonCard };

/** Pairs people with their arrival time and check-out choices, from the on-site list (the summary only says whether they are on site). */
export function cardsFor(people: readonly PersonSummary[], onSite: readonly OnSiteEntry[]): PersonCard[] {
  const byPerson = new Map(onSite.map(row => [row.entry.personId, row] as const));

  return people.map(person => {
    const row = byPerson.get(person.id);
    if (!row) {
      return { person, onSiteSince: null };
    }

    return {
      person,
      onSiteSince: row.entry.checkedInAt,
      checkOut: { isMinor: row.isMinor, pickupOptions: row.pickupOptions },
    };
  });
}

/** A scan answer, with the arrival time and check-out choices attached when the person is on site. */
export function lookupFor(scan: ScanResult, onSite: readonly OnSiteEntry[]): Lookup {
  if (scan.kind === 'unknown') {
    return { kind: 'unknown' };
  }
  const [card] = cardsFor([scan.person], onSite);

  return card ? { kind: 'person', card } : { kind: 'unknown' };
}
