'use client';

import { useActionState } from 'react';
import { idle } from '@buxa/shared';
import { cancelEnrolmentAction } from '@/actions/classes';
import { ActionMessage } from './ActionMessage';
import { HiddenField, Button } from '@/components/atoms';

/** Cancels one enrolment. The label names the camper, so a screen reader user knows which row the button belongs to. */
export function CancelEnrolmentButton({
  classId,
  enrolmentId,
  camperName,
}: {
  classId: string;
  enrolmentId: string;
  camperName: string;
}) {
  const [state, formAction, pending] = useActionState(cancelEnrolmentAction, idle);

  return (
    <form action={formAction} className="classes-inline">
      <HiddenField name="classId" value={classId} />
      <HiddenField name="enrolmentId" value={enrolmentId} />
      <Button variant="glass-danger" size="sm" type="submit" aria-label={`Withdraw ${camperName}`} disabled={pending}>
        Withdraw
      </Button>
      <ActionMessage state={state} />
    </form>
  );
}
