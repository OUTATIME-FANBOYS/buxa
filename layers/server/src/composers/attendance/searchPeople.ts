'use server';

import { unsignedCampers } from '../../waivers/waivers';
import { can, isVolunteerView, MAX_SEARCH_RESULTS } from '@buxa/domain';
import { getRuntime } from '../../shared/runtime';
import { cardsFor, type PersonCard } from '@buxa/shared';
import { SearchInputSchema } from '@buxa/shared';
import { runAttendanceAction } from './runAction';
import type { ActionOutcome } from '@buxa/shared';

/** Type-ahead name search for the check-in screen. At most MAX_SEARCH_RESULTS people; an empty query finds nobody. */
export async function searchPeopleAction(input: unknown): Promise<ActionOutcome<PersonCard[]>> {
  return runAttendanceAction(SearchInputSchema, input, async (actor, data) => {
    if (data.query === '') {
      return [];
    }
    const { services } = getRuntime();
    const people = isVolunteerView(actor)
      ? await services.people.findForCheckIn(actor, data.query)
      : await services.people.list(actor, { query: data.query });

    const onSite = await services.attendance.onSite(actor);
    const cards = cardsFor(people.slice(0, MAX_SEARCH_RESULTS), onSite);
    if (isVolunteerView(actor)) {
      return cards;
    }
    const ids = cards.map(card => card.person.id);
    const unsigned = await unsignedCampers(getRuntime().pool, actor, ids);
    const families = can(actor, 'people:read_child_details') ? await services.people.familiesOf(actor, ids) : null;
    const here = new Set(onSite.map(row => row.entry.personId));

    return cards.map(card => {
      const family = families?.get(card.person.id);

      return {
        ...card,
        ...(families
          ? { family: family ? { ...family, campers: family.campers.filter(c => !here.has(c.id)) } : null }
          : {}),
        ...(unsigned.has(card.person.id) ? { waiverUnsigned: true } : {}),
      };
    });
  });
}
