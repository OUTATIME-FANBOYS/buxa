'use client';

import { DialogActionButton } from '@/components/components/shared';
import { deleteRuleAction } from '@/actions/scheduling';
import { HiddenField } from '@/components/atoms';
import { fieldError } from '@buxa/shared';

/** Deletes one rule after a confirm. Bookings made after that are no longer checked against it. */
export function DeleteRuleButton({ ruleId, label }: { ruleId: string; label: string }) {
  return (
    <DialogActionButton
      trigger={{
        variant: 'danger-soft',
        size: 'sm',
        icon: 'trash',
        children: 'Delete',
        'aria-label': `Delete ${label}`,
      }}
      shell="server"
      formId={`delete-rule-${ruleId}`}
      action={deleteRuleAction}
      successMessage="Rule deleted."
      title="Delete rule?"
      variant="danger"
      confirmLabel="Delete rule"
      pendingLabel="Deleting..."
    >
      {api => (
        <>
          <HiddenField name="ruleId" value={ruleId} />
          <p className="class-helper">{label} will stop being checked. Bookings already made are not changed.</p>
          {api.state.status === 'error' && (
            <p className="field-error" role="alert">
              {fieldError(api.state, 'ruleId') ?? api.state.message}
            </p>
          )}
        </>
      )}
    </DialogActionButton>
  );
}
