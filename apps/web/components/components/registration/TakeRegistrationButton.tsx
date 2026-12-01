'use client';

import type { ClockFormat, CustomField, FormAttachment } from '@buxa/contracts';
import { DialogActionButton } from '@/components/components';
import { RegisterForm, type RegisterCamper, type RegisterSession } from './RegisterForm';

const FORM_ID = 'take-registration-form';

/**
 * The Take a registration button on a published form's page. It opens the family's registration form in a dialog, so the form's
 * page stays in view. Cancel and Record registration sit in the dialog's pinned footer, outside the scrolling body.
 */
export function TakeRegistrationButton({
  formId,
  sessions,
  campers,
  timeZone,
  clockFormat,
  fields,
  attachments,
}: {
  formId: string;
  sessions: readonly RegisterSession[];
  campers: readonly RegisterCamper[];
  timeZone: string;
  clockFormat: ClockFormat;
  fields: readonly CustomField[];
  attachments: readonly FormAttachment[];
}) {
  return (
    <DialogActionButton
      trigger={{ variant: 'glass', icon: 'plus', children: 'Take a registration' }}
      shell="form"
      title="Take a registration"
      formId={FORM_ID}
      submitLabel="Record registration"
      pendingLabel="Recording..."
      submitIcon="plus"
    >
      {api => (
        <RegisterForm
          formId={formId}
          id={FORM_ID}
          variant="dialog"
          sessions={sessions}
          campers={campers}
          timeZone={timeZone}
          clockFormat={clockFormat}
          fields={fields}
          attachments={attachments}
          onPendingChange={api.setPending}
          onSaved={api.succeed}
        />
      )}
    </DialogActionButton>
  );
}
