import { notFound } from 'next/navigation';
import { getCurrentCamp, requireSession, toActor } from '../../../shared/session';
import type { CampMembership, Session } from '../../../shared/auth/session';
import type { Actor } from '@buxa/domain';
import { withMemberOptions } from '../../shared/members/withMemberOptions';

export interface CampContext {
  session: Session;
  camp: CampMembership;
  actor: Actor;
}

/**
 * Who is asking, and which camp they are working in. Null when no camp is selected, for callers that answer in their own way
 * (an action refuses, a page answers not-found).
 */
export async function findCampContext(): Promise<CampContext | null> {
  const session = await requireSession();
  const camp = await getCurrentCamp(session);

  return camp ? { session, camp, actor: await withMemberOptions(toActor(session, camp)) } : null;
}

/**
 * Who is looking at which camp, for a page inside the camp area. The camp layout shows first-run setup instead of the page when
 * there is no camp, so reaching a page without one is a stray request: answer "not found".
 */
export async function campContext(): Promise<CampContext> {
  const context = await findCampContext();
  if (!context) {
    notFound();
  }

  return context;
}
