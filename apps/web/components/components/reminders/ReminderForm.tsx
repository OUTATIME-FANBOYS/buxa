'use client';

import { useActionState, useState } from 'react';
import { Button } from '@/components/atoms';
import { reminderAction } from '@/actions/reminders';

/** Write a reminder, look at the email it would send, then schedule it. */
export function ReminderForm({ sessionId }: { sessionId: string }) {
  const [state, submit, pending] = useActionState(reminderAction, { status: 'idle' as const });
  // Held here so the text is still there after a preview.
  const [body, setBody] = useState('');
  const [day, setDay] = useState('');

  return (
    <form action={submit} className="parent-form">
      <input type="hidden" name="session" value={sessionId} />
      <label className="stack">
        <span>What families need to know</span>
        <textarea name="body" rows={6} maxLength={2000} required value={body} onChange={e => setBody(e.target.value)} />
        <span className="muted small">No child names or medical details: every family in the session gets this.</span>
      </label>
      <label className="stack">
        <span>Send on</span>
        <input type="date" name="day" required value={day} onChange={e => setDay(e.target.value)} />
      </label>
      {state.status === 'error' && <p role="alert">{state.message}</p>}
      {state.status === 'scheduled' && <p role="status">Scheduled.</p>}
      {state.status === 'preview' && (
        <section className="panel stack" aria-label="Preview">
          <p className="muted">{`To ${state.recipients} parent${state.recipients === 1 ? '' : 's'} · ${state.subject}`}</p>
          <p className="waiver-text">{state.text}</p>
        </section>
      )}
      <div className="row">
        <Button variant="glass" type="submit" name="intent" value="preview" disabled={pending}>
          Preview
        </Button>
        <Button variant="primary" type="submit" name="intent" value="schedule" disabled={pending}>
          Schedule
        </Button>
      </div>
    </form>
  );
}
