'use client';

import type { Session } from '@buxa/contracts';
import { DialogActionButton } from '@/components/components';
import { AddMembershipForm } from './AddMembershipForm';

const FORM_ID = 'add-membership-form';

/**
 * The membership card's Add membership button. It opens the form in a pop-up, as Add person does. Saving closes the pop-up and
 * toasts the server's message; Cancel, Escape and the close button close it without saving.
 */
export function AddMembershipButton({ personId, sessions }: { personId: string; sessions: readonly Session[] }) {
  return (
    <DialogActionButton
      trigger={{ variant: 'secondary', icon: 'plus', children: 'Add membership' }}
      shell="form"
      title="Add membership"
      formId={FORM_ID}
      submitLabel="Add membership"
      pendingLabel="Adding…"
      submitIcon="plus"
    >
      {api => (
        <AddMembershipForm
          personId={personId}
          sessions={sessions}
          formId={FORM_ID}
          onPendingChange={api.setPending}
          onSaved={api.succeed}
        />
      )}
    </DialogActionButton>
  );
}
