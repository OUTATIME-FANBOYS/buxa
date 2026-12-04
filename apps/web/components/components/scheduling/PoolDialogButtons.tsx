'use client';

import { DialogActionButton } from '@/components/components/shared';
import { PoolForm, type PoolFormValues } from './PoolForm';

const ADD_FORM_ID = 'add-resource-form';

/** The Resources page's Add resource button. It opens the form in a dialog; Cancel and Add sit in the pinned footer. */
export function AddPoolButton() {
  return (
    <DialogActionButton
      trigger={{ variant: 'primary', icon: 'plus', children: 'Add resource' }}
      shell="form"
      title="Add resource"
      formId={ADD_FORM_ID}
      submitLabel="Add resource"
      pendingLabel="Saving..."
      submitIcon="plus"
    >
      {api => <PoolForm formId={ADD_FORM_ID} onPendingChange={api.setPending} onSaved={api.succeed} />}
    </DialogActionButton>
  );
}

/** Edits one resource's name, units and notes in a dialog. */
export function EditPoolButton({ pool }: { pool: PoolFormValues }) {
  const formId = `edit-resource-${pool.id}`;

  return (
    <DialogActionButton
      trigger={{ variant: 'secondary', size: 'sm', icon: 'edit', children: 'Edit', 'aria-label': `Edit ${pool.name}` }}
      shell="form"
      title={`Edit ${pool.name}`}
      formId={formId}
      submitLabel="Save resource"
      pendingLabel="Saving..."
      submitIcon="save"
    >
      {api => <PoolForm formId={formId} pool={pool} onPendingChange={api.setPending} onSaved={api.succeed} />}
    </DialogActionButton>
  );
}
