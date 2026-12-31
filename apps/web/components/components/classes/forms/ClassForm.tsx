'use client';

import { useActionState, useEffect, useId, useRef, useState } from 'react';
import { DateTimeField, NumberField, TextField, Button } from '@/components/atoms';
import { sessionPath } from '@/config/routes';
import { fieldError, idle, NO_WEEKDAY } from '@buxa/shared';
import { MAX_CAMP_SIZE, MAX_CLASS_AGE, MIN_CAMP_SIZE, MIN_CLASS_AGE } from '@buxa/domain';
import type { Series } from '@buxa/contracts';
import { addSeriesAction, updateSeriesAction } from '@/actions/classes';
import { ActionMessage } from './ActionMessage';
import { InstructorPicker } from './InstructorPicker';
import { WeekdayField } from './WeekdayField';

/** The first and last day of the session a class belongs to (YYYY-MM-DD), or null when the session has none set. */
export interface SessionDates {
  startsOn: string | null;
  endsOn: string | null;
}

/** The datetime-local bounds for a session's days: its first day at 00:00 to its last day at 23:59. */
export function classTimeBounds(dates?: SessionDates): { min?: string; max?: string } {
  return {
    min: dates?.startsOn ? `${dates.startsOn}T00:00` : undefined,
    max: dates?.endsOn ? `${dates.endsOn}T23:59` : undefined,
  };
}

export interface InstructorChoice {
  id: string;
  name: string;
}

/**
 * The class form. With no `series` it is a new class series: its name, ages, camp size, the days ticked (at least one), the Starts and
 * Ends date-times, location and instructors. The server writes the series and one day per ticked weekday in one transaction.
 * With `series` it is the edit of that series: the same form, prefilled from the series. Saving it changes the series' fields, and
 * adds or removes days when the days or the Starts and Ends change (see ClassService.updateSeries). A teacher on the series
 * (`detailsOnly`) sees the name only; the server keeps every other field as saved.
 *
 * `variant` says where it renders: on its own page (a panel, with its own Cancel and save buttons) or in a dialog. A dialog's
 * buttons belong to the dialog's pinned footer, so the form is tied to them by `formId` and reports `pending` through
 * `onPendingChange`. When the save succeeds, `onSaved` runs with the server's message, so the dialog can close and toast it.
 */
export function ClassForm({
  sessionId,
  sessionName,
  sessionDates,
  instructors,
  variant = 'page',
  formId,
  series,
  detailsOnly = false,
  onSaved,
  onPendingChange,
}: {
  sessionId: string;
  sessionName: string;
  /** The session's first and last day: the Starts and Ends fields only offer days inside them. */
  sessionDates?: SessionDates;
  instructors: readonly InstructorChoice[];
  variant?: 'page' | 'dialog';
  /** The id the dialog footer's submit button names with its `form` attribute. */
  formId?: string;
  /** The series being edited. Left out, the form adds a new class. */
  series?: Series;
  /** A teacher on the series: only the name is shown and posted. */
  detailsOnly?: boolean;
  onSaved?: (message: string) => void;
  onPendingChange?: (pending: boolean) => void;
}) {
  const saveAction = series ? updateSeriesAction : addSeriesAction;
  const [state, seriesAction, pending] = useActionState(saveAction, idle);
  const [noWeekday, setNoWeekday] = useState(false);
  const zone = useBrowserZone();
  const bounds = classTimeBounds(sessionDates);
  // Ends follows Starts: the picker offers nothing earlier, and a typed earlier time is named at once. YYYY-MM-DDTHH:MM strings
  // sort by time. The server refuses it too (planSeries).
  const [startsAt, setStartsAt] = useState(series?.startsLocal ?? '');
  const [endsAt, setEndsAt] = useState(series?.endsLocal ?? '');
  const endsMin = bounds.min && bounds.min > startsAt ? bounds.min : startsAt || undefined;
  const endsTooEarly = startsAt !== '' && endsAt !== '' && endsAt <= startsAt;
  // Starts and Ends are posted as typed; the server reads their dates and times in the camp's clock.
  const submit = (data: FormData) => {
    // A class needs at least one day. With none ticked, the form says so and sends nothing. A teacher posts no days.
    const none = !detailsOnly && data.getAll('weekdays').length === 0;
    setNoWeekday(none);
    if (none) {
      return;
    }
    seriesAction(data);
  };
  const formRef = useRef<HTMLFormElement>(null);
  const inDialog = variant === 'dialog';

  useEffect(() => {
    if (state.status === 'error' && state.fieldErrors) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
    if (state.status === 'success') {
      onSaved?.(state.message ?? 'Saved.');
    }
  }, [state, onSaved]);

  useEffect(() => {
    onPendingChange?.(pending);
  }, [pending, onPendingChange]);

  const err = (name: string) => fieldError(state, name);
  // The session's age refusal is about both ages, so it sits under the row rather than in one narrow column.
  const ageError = err('ageRange');
  const ageErrorId = useId();
  const weekdayError = err('weekdays') ?? (noWeekday ? NO_WEEKDAY : undefined);
  const saveLabel = series ? 'Save class' : 'Add class';

  return (
    <form
      id={formId}
      ref={formRef}
      action={submit}
      noValidate
      className={`${inDialog ? '' : 'panel '}class-form class-form-time`}
      aria-describedby="class-form-help"
    >
      <input type="hidden" name="sessionId" value={sessionId} />
      {series && <input type="hidden" name="seriesId" value={series.id} />}
      {detailsOnly && <input type="hidden" name="detailsOnly" value="yes" />}
      <p id="class-form-help" className="class-helper">
        {zone ? `Times are in your time zone (${zone}).` : 'Times are in your time zone.'} The class must fall on days
        inside {sessionName}. Fields marked with an asterisk are required.
      </p>
      <TextField
        label="Class name"
        isRequired
        name="name"
        defaultValue={series?.name ?? ''}
        error={err('name')}
        maxLength={120}
        autoComplete="off"
        autoFocus={!inDialog || series !== undefined}
      />
      {!detailsOnly && (
        <>
          {/* Three equal columns (33%) on one row; the labels and inputs start on the same line. */}
          <div className="buxa:grid buxa:grid-cols-3 buxa:max-[720px]:grid-cols-1 buxa:gap-[var(--s3)] buxa:items-start">
            <NumberField
              label="Youngest age"
              isRequired
              name="minAge"
              minValue={MIN_CLASS_AGE}
              maxValue={MAX_CLASS_AGE}
              defaultValue={series?.ageRange.minAge}
              error={err('minAge')}
              errorId={ageError ? ageErrorId : undefined}
            />
            <NumberField
              label="Oldest age"
              isRequired
              name="maxAge"
              minValue={MIN_CLASS_AGE}
              maxValue={MAX_CLASS_AGE}
              defaultValue={series?.ageRange.maxAge}
              error={err('maxAge')}
              errorId={ageError ? ageErrorId : undefined}
            />
            <NumberField
              label="Camp Size"
              isRequired
              name="capacity"
              minValue={MIN_CAMP_SIZE}
              maxValue={MAX_CAMP_SIZE}
              defaultValue={series?.capacity}
              error={err('capacity')}
            />
          </div>
          {ageError && (
            <p id={ageErrorId} className="field-error" role="alert">
              {ageError}
            </p>
          )}
          {/* Starts and Ends: two equal columns (50%), side by side. */}
          <div className="buxa:grid buxa:grid-cols-2 buxa:max-[480px]:grid-cols-1 buxa:gap-[var(--s3)] buxa:items-end">
            <DateTimeField
              label="Starts"
              isRequired
              name="startsAt"
              minValue={bounds.min}
              maxValue={bounds.max}
              defaultValue={series?.startsLocal ?? null}
              onChange={setStartsAt}
              error={err('startsAt')}
            />
            <DateTimeField
              label="Ends"
              isRequired
              name="endsAt"
              minValue={endsMin}
              maxValue={bounds.max}
              defaultValue={series?.endsLocal ?? null}
              onChange={setEndsAt}
              error={endsTooEarly ? 'Ends must be after Starts.' : err('endsAt')}
            />
          </div>
          <WeekdayField error={weekdayError} initial={series?.weekdays.map(String)} />
          <TextField
            label="Location"
            isRequired
            name="location"
            defaultValue={series?.location ?? ''}
            error={err('location')}
            maxLength={200}
            autoComplete="off"
          />
          <InstructorPicker
            instructors={instructors}
            defaultIds={series?.instructorIds}
            defaultWindows={series?.instructorWindows}
            error={err('instructorWindows')}
          />
        </>
      )}
      <ActionMessage state={state} />
      {!inDialog && (
        <div className="classes-actions">
          <Button variant="ghost" className="classes-target" href={sessionPath(sessionId)}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            icon={series ? 'save' : 'plus'}
            className="classes-target"
            disabled={pending}
          >
            {pending ? 'Saving...' : saveLabel}
          </Button>
        </div>
      )}
    </form>
  );
}

/** The zone the browser types in, read after mount so the server and the first client render agree. */
function useBrowserZone(): string | null {
  const [zone, setZone] = useState<string | null>(null);
  useEffect(() => {
    setZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  }, []);

  return zone;
}
