'use client';

import { useActionState, useEffect, useRef } from 'react';
import { Field } from '@/components/elements';
import { NumberField, TextField, HiddenField } from '@/components/atoms';
import { fieldError, idle, type ActionState } from '@buxa/shared';
import { createPoolAction, updatePoolAction } from '@/actions/scheduling';

/** A resource as the form edits it. `pool` is absent for a new resource. */
export interface PoolFormValues {
  id: string;
  name: string;
  units: number;
  notes?: string | null;
}

/**
 * A resource (a pool of identical units): its name, how many units the camp has, and notes. It sits in the Add resource or Edit
 * resource pop-up, which ties the Cancel and save buttons to it by `formId`. Owner and admin only; the server checks it again.
 */
export function PoolForm({
  formId,
  pool,
  onPendingChange,
  onSaved,
}: {
  formId: string;
  pool?: PoolFormValues;
  onPendingChange?: (pending: boolean) => void;
  /** Runs with the server's message after a save (the pop-up closes and toasts it). */
  onSaved?: (message: string) => void;
}) {
  const action = pool ? updatePoolAction : createPoolAction;
  const [state, formAction, pending] = useActionState<ActionState, FormData>(action, idle);
  const formRef = useRef<HTMLFormElement>(null);
  const err = (name: string) => fieldError(state, name);

  useEffect(() => {
    onPendingChange?.(pending);
  }, [pending, onPendingChange]);

  useEffect(() => {
    if (state.status === 'error' && state.fieldErrors) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [state]);

  useEffect(() => {
    if (state.status === 'success') {
      onSaved?.(state.message ?? 'Resource saved.');
    }
  }, [state, onSaved]);

  return (
    <form id={formId} ref={formRef} action={formAction} noValidate className="class-form">
      {pool && <HiddenField name="id" value={pool.id} />}
      <TextField
        label="Name"
        isRequired
        name="name"
        defaultValue={pool?.name ?? ''}
        error={err('name')}
        errorRole="status"
        maxLength={120}
        autoComplete="off"
        autoFocus
        hint="For example, Canoes or Kiln."
      />
      <NumberField
        label="Units"
        isRequired
        name="units"
        defaultValue={pool?.units}
        minValue={1}
        error={err('units')}
        hint="How many the camp has. A booking takes some of them."
      />
      <Field label="Notes" error={err('notes')} hint="Optional. Shown to staff.">
        <textarea
          name="notes"
          rows={3}
          maxLength={500}
          defaultValue={pool?.notes ?? ''}
          aria-invalid={err('notes') ? true : undefined}
        />
      </Field>
      {state.status === 'error' && !state.fieldErrors && (
        <p className="field-error" role="alert">
          {state.message}
        </p>
      )}
    </form>
  );
}
