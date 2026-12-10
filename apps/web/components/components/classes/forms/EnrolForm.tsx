'use client';

import { useActionState, useEffect, useRef } from 'react';
import { HiddenField, Select, TextField } from '@/components/atoms';
import { fieldError, idle } from '@buxa/shared';
import { enrolAction } from '@/actions/classes';
import { ActionMessage } from './ActionMessage';

interface CamperChoice {
  id: string;
  name: string;
}

/**
 * The body of the enrol dialog: pick a camper, and in waitlist mode the camper joins the waitlist instead of taking a place. The
 * dialog's footer submits it through `formId`. An override reason is shown to admins only (the service checks the permission again).
 * `onSaved` runs with the server's message once the camper is placed, so the dialog can close and toast it.
 */
export function EnrolForm({
  classId,
  campers,
  canOverride,
  mode,
  formId,
  onPendingChange,
  onSaved,
}: {
  classId: string;
  campers: readonly CamperChoice[];
  canOverride: boolean;
  mode: 'enrol' | 'waitlist';
  formId: string;
  onPendingChange?: (pending: boolean) => void;
  onSaved?: (message: string) => void;
}) {
  const [state, formAction, pending] = useActionState(enrolAction, idle);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    onPendingChange?.(pending);
  }, [pending, onPendingChange]);

  useEffect(() => {
    if (state.status === 'success') {
      onSaved?.(state.message ?? 'Saved.');
    }
  }, [state, onSaved]);

  // A field error moves focus to the first invalid field, so the person can correct it without searching the page.
  useEffect(() => {
    if (state.status === 'error' && state.fieldErrors) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [state]);

  const camperError = fieldError(state, 'camperId');
  const noCampers = campers.length === 0;

  return (
    <form ref={formRef} id={formId} action={formAction} className="stack" aria-label="Choose a camper">
      <HiddenField name="classId" value={classId} />
      <HiddenField name="intent" value={mode === 'enrol' ? 'enrol' : 'waitlist'} />
      <Select
        label="Camper *"
        name="camperId"
        error={camperError}
        placeholder={noCampers ? 'No campers in the camp yet' : 'Choose a camper'}
        isDisabled={noCampers}
        options={campers.map(c => ({ value: c.id, label: c.name }))}
      />
      {canOverride && (
        <TextField
          label="Override reason (admins only)"
          name="overrideReason"
          error={fieldError(state, 'override')}
          hint="Needed only to place a camper who clashes with another session. The reason is kept in the audit log."
          maxLength={500}
          autoComplete="off"
        />
      )}
      <ActionMessage state={state} />
    </form>
  );
}
