import { actorFor } from '@buxa/server/shared/auth/orgScope';
import { authedRoute } from '@buxa/server/shared/http/route';

export const dynamic = 'force-dynamic';

/** Everyone in the camp named by the x-org-id header. */
export const GET = authedRoute(({ request, session, runtime }) =>
  runtime.services.orgs.listMembers(actorFor(request.headers, session)),
);
