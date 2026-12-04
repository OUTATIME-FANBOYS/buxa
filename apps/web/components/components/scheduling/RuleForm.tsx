'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { DatePicker, NumberField, Select, TextField, HiddenField } from '@/components/atoms';
import { fieldError, idle, RULE_KIND_LABEL, type ActionState, type RuleFormValues } from '@buxa/shared';
import type { RuleKind } from '@buxa/domain';
import { upsertRuleAction } from '@/actions/scheduling';

export interface RulePoolOption {
  id: string;
  name: string;
}

const KIND_OPTIONS = (Object.keys(RULE_KIND_LABEL) as RuleKind[]).map(kind => ({
  value: kind,
  label: RULE_KIND_LABEL[kind],
}));

/** The kind a select value names. Anything unknown falls back to working hours, the first kind. */
const kindOf = (value: string | null): RuleKind =>
  value === 'rest-period' || value === 'opening-hours' ? value : 'working-hours';

/**
 * A camp rule: its kind, then the fields that kind needs. Working hours and rest are per person; opening hours are per resource,
 * for a run of days. Times are read in the camp's time zone. The rule's id is posted when it is being changed.
 */
export function RuleForm({
  formId,
  ruleId,
  initial,
  pools,
  timeZone,
  onPendingChange,
  onSaved,
}: {
  formId: string;
  /** Set when the rule exists, so the save changes it. */
  ruleId?: string;
  initial: RuleFormValues;
  pools: readonly RulePoolOption[];
  timeZone: string;
  onPendingChange?: (pending: boolean) => void;
  onSaved?: (message: string) => void;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(upsertRuleAction, idle);
  const [kind, setKind] = useState<RuleKind>(initial.kind);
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
      onSaved?.(state.message ?? 'Rule saved.');
    }
  }, [state, onSaved]);

  return (
    <form id={formId} ref={formRef} action={formAction} noValidate className="class-form">
      {ruleId && <HiddenField name="ruleId" value={ruleId} />}
      <Select
        label="Kind of rule"
        name="kind"
        isRequired
        options={KIND_OPTIONS}
        value={kind}
        onChange={value => setKind(kindOf(value))}
        error={err('kind')}
      />
      {kind === 'working-hours' && (
        <NumberField
          label="Most hours a day"
          isRequired
          name="maxHours"
          defaultValue={initial.maxHours}
          minValue={0.5}
          error={err('maxHours')}
          hint="For each person, on each camp day."
        />
      )}
      {kind === 'rest-period' && (
        <NumberField
          label="Least hours of rest"
          isRequired
          name="minHours"
          defaultValue={initial.minHours}
          minValue={0}
          error={err('minHours')}
          hint="Between one booking and the next, for each person."
        />
      )}
      {kind === 'opening-hours' && (
        <>
          <Select
            label="Resource"
            name="subjectId"
            isRequired
            options={pools.map(pool => ({ value: pool.id, label: pool.name }))}
            defaultValue={initial.subjectId || null}
            placeholder="Choose a resource"
            error={err('subjectId')}
            hint={pools.length === 0 ? 'Add a resource first.' : undefined}
          />
          <DatePicker
            label="First day"
            name="firstDay"
            isRequired
            defaultValue={initial.firstDay || null}
            error={err('firstDay')}
          />
          <DatePicker
            label="Last day"
            name="lastDay"
            isRequired
            defaultValue={initial.lastDay || null}
            error={err('lastDay')}
          />
          <TextField
            label="Opens"
            isRequired
            name="opens"
            defaultValue={initial.opens}
            placeholder="08:00"
            error={err('opens')}
            hint={`24-hour time in ${timeZone}.`}
          />
          <TextField
            label="Closes"
            isRequired
            name="closes"
            defaultValue={initial.closes}
            placeholder="18:00"
            error={err('closes')}
            hint="A time before Opens closes the next day."
          />
        </>
      )}
      {state.status === 'error' && !state.fieldErrors && (
        <p className="field-error" role="alert">
          {state.message}
        </p>
      )}
    </form>
  );
}
