import 'server-only';
import type { Person } from '@buxa/contracts';
import type { Actor } from '@buxa/domain';
import { isHttpError } from '../../shared/http/errors';
import { recordView } from '../../shared/audit/accessLog';
import { getRuntime } from '../../shared/runtime';

/**
 * One person for the detail page, or null when the service says there is no such person in this camp (404). Other failures are thrown.
 */
export async function loadPerson(actor: Actor, id: string): Promise<Person | null> {
  try {
    const services = getRuntime().services;
    const person = await services.people.get(actor, id);
    if (person) {
      await recordView(services.accessLog, actor, 'person', [id]);
    }

    return person;
  } catch (error) {
    if (isHttpError(error) && error.statusCode === 404) {
      return null;
    }
    throw error;
  }
}
