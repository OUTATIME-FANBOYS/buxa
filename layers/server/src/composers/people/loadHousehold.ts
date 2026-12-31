import 'server-only';
import type { Household } from '@buxa/contracts';
import type { Actor } from '@buxa/domain';
import { isHttpError } from '../../shared/http/errors';
import { recordView } from '../../shared/audit/accessLog';
import { getRuntime } from '../../shared/runtime';

/** A household, or null when it is not in this camp (404). Other failures are thrown. */
export async function loadHousehold(actor: Actor, id: string): Promise<Household | null> {
  try {
    const services = getRuntime().services;
    const household = await services.people.getHousehold(actor, id);
    if (household) {
      await recordView(services.accessLog, actor, 'household', [id]);
    }

    return household;
  } catch (error) {
    if (isHttpError(error) && error.statusCode === 404) {
      return null;
    }
    throw error;
  }
}
