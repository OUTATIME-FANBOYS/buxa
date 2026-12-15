'use client';

import { DialogActionButton } from '@/components/components';
import { ClassForm, type InstructorChoice } from './ClassForm';

const FORM_ID = 'new-class-form';

/**
 * The session page's New class button. It opens the add form in a dialog, so the session's classes stay in view; the dialog closes
 * on Escape, the close button or Cancel, and focus returns to this button. Cancel and Add class sit in the pinned footer.
 */
export function NewClassButton({
  sessionId,
  sessionName,
  instructors,
}: {
  sessionId: string;
  sessionName: string;
  instructors: readonly InstructorChoice[];
}) {
  return (
    <DialogActionButton
      trigger={{ variant: 'primary', size: 'sm', icon: 'plus', children: 'New class' }}
      shell="form"
      title="New class"
      formId={FORM_ID}
      submitLabel="Add class"
      pendingLabel="Saving..."
      submitIcon="plus"
    >
      {api => (
        <ClassForm
          sessionId={sessionId}
          sessionName={sessionName}
          instructors={instructors}
          variant="dialog"
          formId={FORM_ID}
          onPendingChange={api.setPending}
          onSaved={api.succeed}
        />
      )}
    </DialogActionButton>
  );
}
