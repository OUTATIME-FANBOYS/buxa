'use client';

import { useActionState, useEffect, useRef, useState, type FormEvent } from 'react';
import { Field } from '@/components/elements';
import { DateTimeField, NumberField, Select, Button } from '@/components/atoms';
import { createBookingAction } from '@/actions/scheduling';
import {
  checkPoolSpan,
  formatCampDateTime,
  idleBooking,
  violationLabel,
  wallTimeToInstant,
  type BookingSpan,
  type BookingState,
} from '@buxa/shared';
import type { ClockFormat } from '@buxa/domain';
import { ClashPreview } from './ClashPreview';

export interface BookingPoolOption {
  id: string;
  name: string;
  units: number;
}

export interface BookingPersonOption {
  id: string;
  name: string;
}

/** What the form has typed so far, read back from the fields to show the clash preview. */
interface Draft {
  poolId: string;
  quantity: number;
  startsAt: string;
  endsAt: string;
}

const EMPTY_DRAFT: Draft = { poolId: '', quantity: 1, startsAt: '', endsAt: '' };

function readDraft(form: HTMLFormElement): Draft {
  const data = new FormData(form);
  const text = (name: string): string => {
    const value = data.get(name);

    return typeof value === 'string' ? value : '';
  };

  return {
    poolId: text('poolId'),
    quantity: Number(text('quantity')),
    startsAt: text('startsAt'),
    endsAt: text('endsAt'),
  };
}

/**
 * Book units of a resource for a time. As the person fills it in, the form shows the units still free and any booking that would
 * clash (display only). On save the server decides: a clash is refused with the spans, and a booking that breaks a camp rule asks
 * for a reason before it is saved. Times are camp wall-clock values, in the camp's time zone.
 */
export function BookingForm({
  pools,
  people,
  spans,
  timeZone,
  clockFormat,
}: {
  pools: readonly BookingPoolOption[];
  people: readonly BookingPersonOption[];
  /** The bookings the page lists. The clash preview checks against these. */
  spans: readonly BookingSpan[];
  timeZone: string;
  clockFormat: ClockFormat;
}) {
  const [state, formAction, pending] = useActionState<BookingState, FormData>(createBookingAction, idleBooking);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.status === 'error' && state.fieldErrors) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
    if (state.status === 'saved') {
      formRef.current?.reset();
    }
  }, [state]);

  const pool = pools.find(option => option.id === draft.poolId) ?? null;
  const startsAt = wallTimeToInstant(draft.startsAt, timeZone);
  const endsAt = wallTimeToInstant(draft.endsAt, timeZone);
  const check =
    pool && startsAt && endsAt
      ? checkPoolSpan(pool.units, spans, { poolId: pool.id, quantity: draft.quantity, startsAt, endsAt })
      : null;
  const err = (name: string) =>
    state.status === 'error' || state.status === 'rule-break' ? state.fieldErrors?.[name] : undefined;
  const labelOf = (id: string): string => spans.find(span => span.id === id)?.label ?? 'Another booking';

  return (
    <form
      ref={formRef}
      action={formAction}
      noValidate
      className="class-form booking-form"
      onChange={(event: FormEvent<HTMLFormElement>) => setDraft(readDraft(event.currentTarget))}
      onReset={() => setDraft(EMPTY_DRAFT)}
    >
      <Select
        label="Resource"
        name="poolId"
        isRequired
        placeholder="Choose a resource"
        options={pools.map(option => ({ value: option.id, label: `${option.name} (${option.units} units)` }))}
        error={err('poolId')}
      />
      <DateTimeField
        label="Starts"
        name="startsAt"
        isRequired
        error={err('startsAt')}
        hint={`In the camp's time zone, ${timeZone}.`}
      />
      <DateTimeField label="Ends" name="endsAt" isRequired error={err('endsAt')} />
      <NumberField label="Units" name="quantity" isRequired defaultValue={1} minValue={1} error={err('quantity')} />
      <Select
        label="For (optional)"
        name="personId"
        placeholder="No one"
        options={people.map(person => ({ value: person.id, label: person.name }))}
        error={err('personId')}
      />
      <ClashPreview check={check} units={pool?.units ?? 0} quantity={draft.quantity} poolName={pool?.name ?? null} />

      {state.status === 'rule-break' && (
        <div className="booking-rule">
          <p>This booking breaks a camp rule. Give a reason to book it anyway.</p>
          <ul>
            {state.violations.map((violation, index) => (
              <li key={`${violation.kind}-${index}`}>{violationLabel(violation)}</li>
            ))}
          </ul>
          <Field label="Reason" error={err('reason')} hint="Saved with the booking, so others can see why.">
            <textarea
              name="reason"
              rows={2}
              maxLength={500}
              aria-required="true"
              aria-invalid={err('reason') ? true : undefined}
            />
          </Field>
        </div>
      )}
      {state.status === 'full' && (
        <div role="alert" className="field-error">
          <p>{state.message}</p>
          <ul>
            {state.clashes.map(clash => (
              <li key={`${clash.poolId}-${clash.startsAt}`}>
                Needs {clash.usage} of {clash.capacity} units from{' '}
                {formatCampDateTime(clash.startsAt, timeZone, clockFormat)} to{' '}
                {formatCampDateTime(clash.endsAt, timeZone, clockFormat)}. Clashes with:{' '}
                {clash.bookingIds.map(labelOf).join('; ')}.
              </li>
            ))}
          </ul>
        </div>
      )}
      {state.status === 'error' && (
        <p className="field-error" role="alert">
          {state.message}
        </p>
      )}
      {state.status === 'saved' && <p role="status">{state.message}</p>}

      <div className="classes-actions">
        <Button type="submit" variant="primary" icon="calendar-days" disabled={pending}>
          {pending ? 'Saving...' : state.status === 'rule-break' ? 'Book with reason' : 'Book'}
        </Button>
      </div>
    </form>
  );
}
