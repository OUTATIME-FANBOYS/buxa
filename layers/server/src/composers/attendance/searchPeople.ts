'use server';

import { isVolunteerView, MAX_SEARCH_RESULTS } from '@buxa/domain';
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

    return cardsFor(people.slice(0, MAX_SEARCH_RESULTS), await services.attendance.onSite(actor));
  });
}
