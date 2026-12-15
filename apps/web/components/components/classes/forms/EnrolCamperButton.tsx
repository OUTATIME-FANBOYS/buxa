'use client';

import { DialogActionButton } from '@/components/components/shared';
import { EnrolForm } from './EnrolForm';

/**
 * "+ Enrol camper" or "Add to waitlist": each opens the same dialog, in its own mode. The dialog's footer submits the form, closes on
 * success and toasts the server's message. A full class offers only the waitlist, so the caller picks the mode.
 */
export function EnrolCamperButton({
  mode,
  classId,
  className,
  campers,
  canOverride,
}: {
  mode: 'enrol' | 'waitlist';
  classId: string;
  /** The class's name, for the dialog title. */
  className: string;
  campers: readonly { id: string; name: string }[];
  canOverride: boolean;
}) {
  const formId = `enrol-${mode}-${classId}`;
  const enrol = mode === 'enrol';

  return (
    <DialogActionButton
      trigger={{
        variant: enrol ? 'primary' : 'secondary',
        size: 'sm',
        icon: enrol ? 'plus' : 'user-plus',
        children: enrol ? 'Enrol camper' : 'Add to waitlist',
      }}
      shell="form"
      title={enrol ? `Enrol a camper in ${className}` : `Add a camper to the ${className} waitlist`}
      formId={formId}
      submitLabel={enrol ? 'Enrol camper' : 'Add to waitlist'}
      pendingLabel="Saving..."
      submitIcon={enrol ? 'plus' : 'user-plus'}
    >
      {api => (
        <EnrolForm
          classId={classId}
          campers={campers}
          canOverride={canOverride}
          mode={mode}
          formId={formId}
          onPendingChange={api.setPending}
          onSaved={api.succeed}
        />
      )}
    </DialogActionButton>
  );
}
