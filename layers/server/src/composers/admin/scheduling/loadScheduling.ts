import type { Actor } from '@buxa/domain';
import type { Booking, Resource, RuleRecord } from '@buxa/contracts';
import { getRuntime } from '../../../shared/runtime';
export type { ConflictReportResult } from '../../../scheduling/SchedulingService';
import type { ConflictReportResult } from '../../../scheduling/SchedulingService';

/*
 * Reads for the scheduling screens. Each one goes through the service, which checks the permission (scheduling:read for the lists
 * and the conflict report). The screens call these from server components; the client calls the actions in this folder.
 */

export const loadPools = (actor: Actor): Promise<Resource[]> => getRuntime().services.scheduling.listPools(actor);

export const loadRules = (actor: Actor): Promise<RuleRecord[]> => getRuntime().services.scheduling.listRules(actor);

export const loadBookings = (actor: Actor, query: unknown): Promise<Booking[]> =>
  getRuntime().services.scheduling.listBookings(actor, query);

export const loadConflictReport = (actor: Actor, range: unknown): Promise<ConflictReportResult> =>
  getRuntime().services.scheduling.conflictReport(actor, range);

/** A person as the booking form lists them: their id and a name to show. Archived people are left out. */
export interface PersonOption {
  id: string;
  name: string;
}

export async function loadPersonOptions(actor: Actor): Promise<PersonOption[]> {
  const people = await getRuntime().services.people.list(actor);

  return people
    .filter(person => !person.archived)
    .map(person => ({ id: person.id, name: `${person.givenName} ${person.familyName}`.trim() }));
}
