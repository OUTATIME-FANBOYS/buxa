'use client';

import { DialogActionButton } from '@/components/components';
import { NewSessionForm } from './NewSessionForm';

const FORM_ID = 'new-session-form';

/**
 * The Sessions page's New session button. It opens the create form in a dialog, so the list stays in view; the dialog closes
 * on Escape, the close button or Cancel, and focus returns to this button. Cancel and Create session sit in the dialog's pinned
 * footer, outside the scrolling body.
 */
export function NewSessionButton() {
  return (
    <DialogActionButton
      trigger={{ variant: 'primary', icon: 'plus', className: 'classes-target', children: 'New session' }}
      shell="form"
      title="New session"
      formId={FORM_ID}
      submitLabel="Create session"
      pendingLabel="Saving..."
      submitIcon="plus"
    >
      {api => (
        <NewSessionForm variant="dialog" formId={FORM_ID} onPendingChange={api.setPending} onSaved={api.succeed} />
      )}
    </DialogActionButton>
  );
}
