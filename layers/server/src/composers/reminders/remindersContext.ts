import { can, isUuid, type Actor } from '@buxa/domain';
import { getRuntime } from '../../shared/runtime';
import { currentActor } from '../common/camp';
import { PgReminderRepository } from '../../reminders/PgReminderRepository';

/** Who may use a session's reminders: those who may post messages, with the feature on. Null otherwise. */
export async function remindersContext(
  sessionId: string,
): Promise<{ actor: Actor; repo: PgReminderRepository } | null> {
  const { pool, config } = getRuntime();
  const actor = await currentActor();
  if (!config.remindersEnabled || !actor || !can(actor, 'messages:post') || !isUuid(sessionId)) {
    return null;
  }

  return { actor, repo: new PgReminderRepository(pool, actor.userId, actor.orgId) };
}
