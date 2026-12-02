'use client';

import { useActionState, useEffect } from 'react';
import { Button } from '@/components/elements';
import { restoreOccurrenceAction } from '@/actions/classes';
import { idle } from '@buxa/shared';
import { useUi } from '@buxa/middleware/providers/UiProvider';

/** Puts a cancelled day back on. The day keeps its own time; its reason is cleared. */
export function RestoreDayButton({
  occurrenceId,
  sessionId,
  dayLabel,
}: {
  occurrenceId: string;
  sessionId: string;
  dayLabel: string;
}) {
  const [state, formAction, pending] = useActionState(restoreOccurrenceAction, idle);
  const { toast } = useUi();
  useEffect(() => {
    if (state.status === 'success') {
      toast(state.message ?? 'Day restored.');
    }
  }, [state, toast]);

  return (
    <form action={formAction}>
      <input type="hidden" name="occurrenceId" value={occurrenceId} />
      <input type="hidden" name="sessionId" value={sessionId} />
      <Button type="submit" variant="glass" size="sm" icon="undo" disabled={pending} aria-label={`Restore ${dayLabel}`}>
        {pending ? 'Restoring...' : 'Restore'}
      </Button>
      {state.status === 'error' && <span className="field-error">{state.message}</span>}
    </form>
  );
}
