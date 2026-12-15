'use client';

import { deleteSeriesAction, cancelOccurrenceAction } from '@/actions/classes';
import { unassignAction } from '@/actions/groups';
import { HiddenField, TextField } from '@/components/atoms';
import { fieldError, type ActionState } from '@buxa/shared';
import { DialogActionButton, type DialogActionTrigger } from './DialogActionButton';

/**
 * A refusal the form cannot pin to one field, shown in the body. `alert` announces it at once (a form-level error); `polite` waits
 * for the screen reader. A field error is shown beside its field by the body, so `alert` leaves those out.
 */
function Refusal({ state, announce }: { state: ActionState; announce: 'alert' | 'polite' }) {
  if (state.status !== 'error' || (announce === 'alert' && state.fieldErrors)) {
    return null;
  }

  return (
    <p
      className="field-error"
      role={announce === 'alert' ? 'alert' : undefined}
      aria-live={announce === 'polite' ? 'polite' : undefined}
    >
      {state.message}
    </p>
  );
}

export type ServerActionButtonProps =
  | {
      variant: 'deleteClass';
      seriesId: string;
      sessionId: string;
      className: string;
      /** The menu opens the confirmation directly, so the dialog starts open and the trigger is not shown. */
      initialOpen?: boolean;
      onClose?: () => void;
      hideTrigger?: boolean;
    }
  | { variant: 'cancelDay'; occurrenceId: string; sessionId: string; dayLabel: string }
  | { variant: 'unassign'; sessionId: string; personId: string; personName: string; groupName: string };

/**
 * The one module for the row actions that open a confirmation and run a Server Action. Each variant names its trigger, its prompt and
 * its body; the dialog (pending label, refusals, toast on success, close) is the shared DialogActionButton's server shell.
 */
export function ServerActionButton(props: ServerActionButtonProps) {
  switch (props.variant) {
    case 'deleteClass':
      return <DeleteClass {...props} />;
    case 'cancelDay':
      return <CancelDay {...props} />;
    case 'unassign':
      return <Unassign {...props} />;
  }
}

/** Deletes a class after a confirmation. A class with enrolments is refused by the server, and the reason shows in the dialog. */
function DeleteClass({
  seriesId,
  sessionId,
  className,
  initialOpen,
  onClose,
  hideTrigger,
}: Extract<ServerActionButtonProps, { variant: 'deleteClass' }>) {
  const trigger: DialogActionTrigger = {
    variant: 'glass-danger',
    size: 'sm',
    iconOnly: true,
    icon: 'trash',
    'aria-label': `Delete ${className}`,
    title: 'Delete class',
  };

  return (
    <DialogActionButton
      initialOpen={initialOpen}
      onClose={onClose}
      hideTrigger={hideTrigger}
      trigger={trigger}
      shell="server"
      formId="delete-class-form"
      action={deleteSeriesAction}
      successMessage="Class deleted."
      title="Delete class?"
      variant="danger"
      className="class-dialog"
      confirmLabel="Delete class"
      pendingLabel="Deleting..."
    >
      {api => (
        <>
          <input type="hidden" name="seriesId" value={seriesId} />
          <input type="hidden" name="sessionId" value={sessionId} />
          <p className="class-helper">
            {className} and every one of its days will be removed from this session. A class with enrolments cannot be
            deleted: cancel them first.
          </p>
          <Refusal state={api.state} announce="alert" />
        </>
      )}
    </DialogActionButton>
  );
}

/** Cancels one day of a series. A reason is required; it is shown on the day and kept in the audit log. */
function CancelDay({ occurrenceId, sessionId, dayLabel }: Extract<ServerActionButtonProps, { variant: 'cancelDay' }>) {
  return (
    <DialogActionButton
      trigger={{ variant: 'glass-danger', size: 'sm', children: 'Cancel day' }}
      shell="server"
      formId="cancel-day-form"
      action={cancelOccurrenceAction}
      successMessage="Day cancelled."
      title={`Cancel ${dayLabel}?`}
      variant="danger"
      className="class-dialog"
      confirmLabel="Cancel day"
      pendingLabel="Cancelling..."
    >
      {api => (
        <>
          <input type="hidden" name="occurrenceId" value={occurrenceId} />
          <input type="hidden" name="sessionId" value={sessionId} />
          <p className="class-helper">
            The rest of the class goes on as planned. Enrolled campers keep their place in the class.
          </p>
          <TextField
            label="Reason"
            isRequired
            name="reason"
            maxLength={500}
            autoComplete="off"
            autoFocus
            error={fieldError(api.state, 'reason')}
          />
          <Refusal state={api.state} announce="alert" />
        </>
      )}
    </DialogActionButton>
  );
}

/** Takes a person off a group for this session. They can be placed again later. */
function Unassign({
  sessionId,
  personId,
  personName,
  groupName,
}: Extract<ServerActionButtonProps, { variant: 'unassign' }>) {
  return (
    <DialogActionButton
      trigger={{
        variant: 'glass',
        size: 'sm',
        iconOnly: true,
        icon: 'user-minus',
        'aria-label': `Unassign ${personName}`,
        title: `Unassign ${personName}`,
      }}
      shell="server"
      formId="unassign-form"
      action={unassignAction}
      successMessage={`${personName} is unassigned from ${groupName}.`}
      title={`Unassign ${personName}`}
      variant="neutral"
      className="class-dialog"
      confirmLabel="Unassign"
      confirmIcon="user-minus"
      pendingLabel="Unassigning..."
    >
      {api => (
        <>
          <p className="muted">
            Remove {personName} from {groupName} for this session. They can be placed again later.
          </p>
          <HiddenField name="sessionId" value={sessionId} />
          <HiddenField name="personId" value={personId} />
          <Refusal state={api.state} announce="polite" />
        </>
      )}
    </DialogActionButton>
  );
}
