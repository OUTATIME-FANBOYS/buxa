import {
  BookingInputSchema,
  ResourceInputSchema,
  RuleSchema,
  type BookingInput,
  type Resource,
  type Rule,
} from '@buxa/contracts';
import { addCalendarDays, wallTimeToInstant } from './campWallTime';
import { field, dropBlank, parseWith, type PersonParsed } from '../people/parse';
import { failure, type FieldErrors } from '../actionState';
import type { Interval } from '@buxa/domain';

/*
 * Turns posted scheduling forms into the contract's inputs. The forms type camp wall-clock times (YYYY-MM-DDTHH:MM in the camp's
 * zone); they become instants here, so the service receives the same values the rule checks use. Errors are reported against the
 * field that caused them.
 */

/** Numbers posted from a text field: blank or not a number is 0, which the contract reports as too small. */
const countOf = (value: string): number => {
  const parsed = Number(value);

  return value.trim() === '' || Number.isNaN(parsed) ? 0 : parsed;
};

/** The most days one opening-hours rule covers. Each day is one stored window. */
const MAX_OPENING_DAYS = 366;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** A time of day posted as HH:MM (24-hour). Null when it is not one. */
const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Booking fields, from the form. Times are camp wall-clock values until they are converted. */
export function bookingFormInput(form: FormData, timeZone: string): PersonParsed<BookingInput> {
  const startsRaw = field(form, 'startsAt');
  const endsRaw = field(form, 'endsAt');
  const startsAt = wallTimeToInstant(startsRaw, timeZone);
  const endsAt = wallTimeToInstant(endsRaw, timeZone);
  // A time that did not convert is passed on as typed, so the contract reports it against its field.
  const values = dropBlank(
    {
      poolId: field(form, 'poolId'),
      startsAt: startsAt ?? startsRaw,
      endsAt: endsAt ?? endsRaw,
      personId: field(form, 'personId'),
      reason: field(form, 'reason').trim(),
    },
    ['personId', 'reason'],
  );

  return parseWith(BookingInputSchema, { ...values, quantity: countOf(field(form, 'quantity')) });
}

/** A pool (resource) from the form: its name, how many units, and notes. */
export function resourceFormInput(form: FormData): PersonParsed<Omit<Resource, 'id'>> {
  const values = dropBlank({ name: field(form, 'name').trim(), notes: field(form, 'notes').trim() }, ['notes']);

  return parseWith(ResourceInputSchema, { ...values, units: countOf(field(form, 'units')) });
}

/** The fields of one rule, from the form. `kind` decides which others apply. */
export function ruleFormInput(form: FormData, timeZone: string): PersonParsed<Rule> {
  const kind = field(form, 'kind');
  if (kind === 'working-hours') {
    return parseWith(RuleSchema, { kind, maxHours: countOf(field(form, 'maxHours')) });
  }
  if (kind === 'rest-period') {
    return parseWith(RuleSchema, { kind, minHours: countOf(field(form, 'minHours')) });
  }
  if (kind !== 'opening-hours') {
    return { ok: false, state: failure('Choose a kind of rule.', { kind: 'Choose a kind of rule.' }) };
  }

  const windows = openingWindows({
    subjectId: field(form, 'subjectId'),
    firstDay: field(form, 'firstDay'),
    lastDay: field(form, 'lastDay'),
    opens: field(form, 'opens'),
    closes: field(form, 'closes'),
    timeZone,
  });
  if (!windows.ok) {
    return { ok: false, state: failure('Check the highlighted fields.', windows.fieldErrors) };
  }

  return parseWith(RuleSchema, { kind, subjectId: field(form, 'subjectId'), windows: windows.windows });
}

/** The opening windows for a run of camp days: one window per day, from `opens` to `closes` (a closing time at or before the opening one closes the next day). */
export function openingWindows(input: {
  subjectId: string;
  firstDay: string;
  lastDay: string;
  opens: string;
  closes: string;
  timeZone: string;
}): { ok: true; windows: Interval[] } | { ok: false; fieldErrors: FieldErrors } {
  const fieldErrors: FieldErrors = {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.firstDay)) {
    fieldErrors.firstDay = 'Choose the first day.';
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.lastDay)) {
    fieldErrors.lastDay = 'Choose the last day.';
  }
  if (!CLOCK.test(input.opens)) {
    fieldErrors.opens = 'Use a time like 08:00.';
  }
  if (!CLOCK.test(input.closes)) {
    fieldErrors.closes = 'Use a time like 18:00.';
  }
  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors };
  }
  if (input.lastDay < input.firstDay) {
    return { ok: false, fieldErrors: { lastDay: 'The last day must be on or after the first day.' } };
  }
  if (Date.parse(input.lastDay) - Date.parse(input.firstDay) >= MAX_OPENING_DAYS * MS_PER_DAY) {
    return { ok: false, fieldErrors: { lastDay: `Keep the dates to ${MAX_OPENING_DAYS} days or fewer.` } };
  }

  const windows: Interval[] = [];
  for (let day = input.firstDay; day <= input.lastDay; day = addCalendarDays(day, 1)) {
    const endDay = input.closes <= input.opens ? addCalendarDays(day, 1) : day;
    const start = wallTimeToInstant(`${day}T${input.opens}`, input.timeZone);
    const end = wallTimeToInstant(`${endDay}T${input.closes}`, input.timeZone);
    if (start === null || end === null) {
      return {
        ok: false,
        fieldErrors: { opens: 'One of these times does not exist on the clocks in this camp. Choose another.' },
      };
    }
    windows.push({ start: Date.parse(start), end: Date.parse(end) });
  }

  return { ok: true, windows };
}
