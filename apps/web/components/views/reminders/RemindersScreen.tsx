import { notFound } from 'next/navigation';
import { Button } from '@/components/atoms';
import { PageHeader, Pill } from '@/components/components';
import { ReminderForm } from '@/components/components/reminders';
import { sessionPath } from '@/config/routes';
import { cancelReminderAction } from '@/actions/reminders';
import { loadReminders } from '@buxa/server/composers/index.server';

const TONE = { scheduled: 'info', sent: 'ok', cancelled: 'neutral' } as const;
const LABEL = { scheduled: 'Scheduled', sent: 'Sent', cancelled: 'Cancelled' } as const;

/** A session's reminder emails to families: write one, and see what is scheduled and what went out. */
export async function RemindersScreen({ sessionId }: { sessionId: string }) {
  const page = await loadReminders(sessionId);
  if (!page) {
    notFound();
  }
  const day = (at: Date) =>
    at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: page.timeZone });

  return (
    <div className="page stack">
      <PageHeader
        title="Reminders"
        subtitle={`${page.sessionName} · ${page.families} parent${page.families === 1 ? '' : 's'} with an email`}
        actions={
          <Button variant="glass" size="sm" href={sessionPath(sessionId)}>
            Back to session
          </Button>
        }
      />
      <section className="panel" aria-label="New reminder">
        <ReminderForm sessionId={sessionId} />
      </section>
      {page.reminders.length > 0 && (
        <section className="panel" aria-labelledby="reminders-list">
          <h2 id="reminders-list">Reminders</h2>
          <ul className="parent-rows">
            {page.reminders.map(reminder => (
              <li key={reminder.id}>
                <span className="waiver-text">{reminder.body}</span>
                <span className="muted">
                  {day(reminder.sendAt)}
                  {reminder.status === 'sent' && ` · ${reminder.sent} sent`}
                  {reminder.failed > 0 && ` · ${reminder.failed} failed`}
                </span>
                <Pill tone={TONE[reminder.status]}>{LABEL[reminder.status]}</Pill>
                {reminder.status === 'scheduled' && (
                  <form action={cancelReminderAction}>
                    <input type="hidden" name="session" value={sessionId} />
                    <input type="hidden" name="reminder" value={reminder.id} />
                    <Button variant="ghost" type="submit">
                      Cancel
                    </Button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
