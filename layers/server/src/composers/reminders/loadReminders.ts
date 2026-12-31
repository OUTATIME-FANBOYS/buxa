import { getRuntime } from '../../shared/runtime';
import { campZone } from '../attendance/campActor';
import { remindersContext } from './remindersContext';

/** A session's reminders page. Null when the reader may not use it (the page answers not-found). */
export async function loadReminders(sessionId: string) {
  const context = await remindersContext(sessionId);
  if (!context) {
    return null;
  }
  const session = await getRuntime().services.classes.getSession(context.actor, sessionId);
  if (!session.ok) {
    return null;
  }

  return {
    sessionName: session.value.name,
    timeZone: await campZone(context.actor),
    families: (await context.repo.sessionRecipients(sessionId)).length,
    reminders: await context.repo.listForSession(sessionId),
  };
}
