'use server';

import { getRuntime } from '../../shared/runtime';
import { RATE_RULES, enforceRateLimit } from '../../shared/rateLimit/limiter';
import { lookupFor, type Lookup } from '@buxa/shared';
import { ScanInputSchema } from '@buxa/shared';
import { runAttendanceAction } from './runAction';
import { unsignedCampers } from '../../waivers/waivers';
import type { ActionOutcome } from '@buxa/shared';

/** Read a code from the scanner or camera. One neutral `unknown` for every code that does not identify a person. */
export async function scanCodeAction(input: unknown): Promise<ActionOutcome<Lookup>> {
  return runAttendanceAction(ScanInputSchema, input, async (actor, data) => {
    const runtime = getRuntime();
    await enforceRateLimit(runtime.rateLimiter, RATE_RULES.scanCode, actor.userId);
    const { services } = runtime;
    const scan = await services.credentials.scan(actor, data.raw);

    const lookup = lookupFor(scan, scan.kind === 'person' ? await services.attendance.onSite(actor) : []);
    if (lookup.kind !== 'person') {
      return lookup;
    }
    const unsigned = await unsignedCampers(runtime.pool, actor, [lookup.card.person.id]);

    return unsigned.has(lookup.card.person.id) ? { ...lookup, card: { ...lookup.card, waiverUnsigned: true } } : lookup;
  });
}
