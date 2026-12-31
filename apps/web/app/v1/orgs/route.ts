import { NewOrgInputSchema, TimeZoneSchema } from '@buxa/contracts';
import { DEFAULT_TIMEZONE, canCreateCamp } from '@buxa/domain';
import { forbidden } from '@buxa/server/shared/http/errors';
import { parseBody, readJson } from '@buxa/server/shared/http/parse';
import { authedRoute, created } from '@buxa/server/shared/http/route';
import { RATE_RULES, enforceRateLimit } from '@buxa/server/shared/rateLimit/limiter';

export const dynamic = 'force-dynamic';

/**
 * The API is the one path that creates a camp without a browser, so a missing zone falls back to UTC here (an admin can change
 * it in settings). The camp form always sends the browser's zone and is refused without one.
 */
const ApiNewOrgInputSchema = NewOrgInputSchema.extend({ timezone: TimeZoneSchema.default(DEFAULT_TIMEZONE) });

/** Start a camp; the caller becomes its owner. Limited per person (RATE_RULES.createCamp). */
export const POST = authedRoute(async ({ request, session, runtime }) => {
  // The rule the camp form applies: owners and admins may start a camp, and anyone may start their first. The API has no selected
  // camp, so holding that access in any camp counts.
  const camp =
    session.memberships.find(m => m.role === 'owner' || m.role === 'admin') ?? session.memberships[0] ?? null;
  if (!canCreateCamp({ camp }, session.memberships.length > 0)) {
    throw forbidden('Your role cannot do this');
  }
  await enforceRateLimit(runtime.rateLimiter, RATE_RULES.createCamp, session.user.id);
  const input = parseBody(ApiNewOrgInputSchema, await readJson(request));

  return created(await runtime.services.orgs.createCamp(session.user.id, input));
});
