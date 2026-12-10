'use client';

import { useActionState } from 'react';
import { idle } from '@buxa/shared';
import { Button } from '@/components/atoms';
import { promoteWaitlistAction } from '@/actions/classes';
import { ActionMessage } from './forms';

/**
 * The banner above the enrolments table, shown only when a place is free and someone is waiting. The button moves the first camper
 * on the waitlist into that place. A place freed by a cancellation or an expired hold is given out by the server at once, so this
 * button is for the rest.
 */
export function WaitlistBanner({
  sessionId,
  classId,
  free,
  first,
}: {
  sessionId: string;
  classId: string;
  free: number;
  /** The camper first on the waitlist. */
  first: string;
}) {
  const [state, formAction, pending] = useActionState(promoteWaitlistAction, idle);

  return (
    <div className="waitlist-banner" role="status">
      <p>
        <strong>
          {free} {free === 1 ? 'place is' : 'places are'} free.
        </strong>{' '}
        {first} is first on the waitlist.
      </p>
      <form action={formAction} className="waitlist-banner-action">
        <input type="hidden" name="classId" value={classId} />
        <input type="hidden" name="sessionId" value={sessionId} />
        <Button type="submit" variant="glass" size="sm" disabled={pending}>
          {pending ? 'Moving...' : 'Move to enrolled'}
        </Button>
        <ActionMessage state={state} />
      </form>
    </div>
  );
}
