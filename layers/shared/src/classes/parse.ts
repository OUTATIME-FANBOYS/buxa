import { DEFAULT_CURRENCY, parseMoney } from '@buxa/domain';
import {
  CancelEnrolmentInputSchema,
  ClassInputSchema,
  EnrolInputSchema,
  NewSeriesInputSchema,
  NewSessionInputSchema,
  type CancelEnrolmentInput,
  type ClassInput,
  type EnrolInput,
  type NewSeriesInput,
  type NewSessionInput,
} from '@buxa/contracts';
import { failure, type FieldErrors } from '../actionState';
import { field, fieldAll, parseWith, type PersonParsed } from '../people/parse';
import { CHECK_FIELDS, NO_WEEKDAY, WHOLE_NUMBER } from './copy';

/*
 * Turns posted form fields into the contract's inputs. Problems the form can name in plain words (a blank required number, a time
 * typed wrong) are reported against their field, and the contract's own field errors are added to them, so a person sees every
 * problem at once rather than one at a time.
 */

/** A whole number from a text field. Blank is undefined (and a message when the field is required); other text is refused. */
export function numberField(
  form: FormData,
  name: string,
  problems: FieldErrors,
  required?: string,
): number | undefined {
  const raw = field(form, name).trim();
  if (raw === '') {
    if (required) {
      problems[name] = required;
    }

    return undefined;
  }
  if (!/^\d+$/.test(raw)) {
    problems[name] = WHOLE_NUMBER;

    return undefined;
  }

  return Number(raw);
}

/**
 * Runs the contract over the values and merges its field errors with the form's own. The form's messages win for a field both name,
 * because they say what to type. When there are no form problems, the contract's result is returned unchanged.
 */
function withProblems<T>(
  problems: FieldErrors,
  check: () => PersonParsed<T>,
  renames: Record<string, string> = {},
): PersonParsed<T> {
  const parsed = check();
  const contract: FieldErrors = {};
  if (!parsed.ok && parsed.state.status === 'error') {
    for (const [name, message] of Object.entries(parsed.state.fieldErrors ?? {})) {
      contract[renames[name] ?? name] = message;
    }
  }
  const fieldErrors: FieldErrors = { ...contract, ...problems };
  if (Object.keys(fieldErrors).length === 0) {
    return parsed;
  }

  return { ok: false, state: failure(CHECK_FIELDS, fieldErrors) };
}

const ENTER_DATE_TIME = 'Enter a date and time.';
const NOT_A_DATE_TIME = 'That date or time does not exist. Choose another.';

/** An instant as the browser posts it: an ISO date-time with a Z or an offset (the form converts the local time first). */
const POSTED_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

/** A class time field: blank is refused; text that is not an instant is refused as a time that does not exist in the form's zone. */
function instantField(form: FormData, name: string, problems: FieldErrors): string | undefined {
  const raw = field(form, name).trim();
  if (raw === '') {
    problems[name] = ENTER_DATE_TIME;

    return undefined;
  }
  if (!POSTED_INSTANT.test(raw)) {
    problems[name] = NOT_A_DATE_TIME;

    return undefined;
  }

  return raw;
}

/**
 * A class: its name, ages, camp size, its own time range and location and instructors. The times arrive as instants: the browser
 * converts the local time it shows, so a class is stored at the moment the person meant. Whether a class falls on days inside its
 * session is checked on the server, in the camp's zone.
 */
export function classForm(form: FormData): PersonParsed<ClassInput> {
  const problems: FieldErrors = {};
  const minAge = numberField(form, 'minAge', problems, 'Enter the youngest age.');
  const maxAge = numberField(form, 'maxAge', problems, 'Enter the oldest age.');
  const capacity = numberField(form, 'capacity', problems, 'Enter the camp size.');
  const startsAt = instantField(form, 'startsAt', problems);
  const endsAt = instantField(form, 'endsAt', problems);

  // The contract reports the age-range refinement under `ageRange`; the form shows it on the oldest-age field.
  return withProblems(
    problems,
    () =>
      parseWith<ClassInput>(ClassInputSchema, {
        name: field(form, 'name'),
        ageRange: { minAge, maxAge },
        capacity,
        startsAt,
        endsAt,
        location: field(form, 'location'),
        instructorIds: fieldAll(form, 'instructorIds'),
      }),
    { ageRange: 'maxAge' },
  );
}

/**
 * A class series, from the New class form: the class's own fields, the weekdays ticked, and the Starts and Ends date-times. The
 * Starts and Ends date-times are read as typed, in the camp's clock. The server expands them (planSeries in @buxa/domain).
 */
export function seriesForm(form: FormData): PersonParsed<NewSeriesInput> {
  const problems: FieldErrors = {};
  const minAge = numberField(form, 'minAge', problems, 'Enter the youngest age.');
  const maxAge = numberField(form, 'maxAge', problems, 'Enter the oldest age.');
  const capacity = numberField(form, 'capacity', problems, 'Enter the camp size.');
  const weekdays = fieldAll(form, 'weekdays')
    .map(Number)
    .filter(n => Number.isInteger(n));
  if (weekdays.length === 0) {
    problems.weekdays = NO_WEEKDAY;
  }
  const starts = localDateTime(form, 'startsAt', problems);
  const ends = localDateTime(form, 'endsAt', problems);

  return withProblems(
    problems,
    () =>
      parseWith<NewSeriesInput>(NewSeriesInputSchema, {
        name: field(form, 'name'),
        ageRange: { minAge, maxAge },
        capacity,
        location: field(form, 'location'),
        instructorIds: fieldAll(form, 'instructorIds'),
        instructorWindows: instructorWindows(form),
        weekdays,
        startsAt: starts ? `${starts.date}T${starts.time}` : '',
        endsAt: ends ? `${ends.date}T${ends.time}` : '',
      }),
    { ageRange: 'maxAge' },
  );
}

/** Each chosen instructor's access dates, when the form has the date fields. A blank date is no limit. */
function instructorWindows(form: FormData) {
  const ids = fieldAll(form, 'instructorIds');
  if (!ids.some(id => form.has(`accessFrom:${id}`))) {
    return undefined;
  }

  return ids.map(personId => ({
    personId,
    startsOn: field(form, `accessFrom:${personId}`) || null,
    endsOn: field(form, `accessUntil:${personId}`) || null,
  }));
}

/**
 * A teacher's edit of a series: the form posts the name only, so the rest of the series is kept as it is saved (`saved`). The name is
 * checked the same way a new series' name is. The service refuses any other change a teacher makes.
 */
export function seriesNameForm(form: FormData, saved: NewSeriesInput): PersonParsed<NewSeriesInput> {
  return parseWith<NewSeriesInput>(NewSeriesInputSchema, { ...saved, name: field(form, 'name') });
}

/** A local date-time as a datetime-local field posts it: `2027-07-05T09:00`. The camp's clock is read as typed. */
const LOCAL_DATE_TIME = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/;

/** A datetime-local value, split into its date and its time. Blank or malformed text is reported against its field. */
function localDateTime(
  form: FormData,
  name: string,
  problems: FieldErrors,
): { date: string; time: string } | undefined {
  const raw = field(form, name).trim();
  if (raw === '') {
    problems[name] = ENTER_DATE_TIME;

    return undefined;
  }
  const match = LOCAL_DATE_TIME.exec(raw);
  if (!match?.[1] || !match[2]) {
    problems[name] = NOT_A_DATE_TIME;

    return undefined;
  }

  return { date: match[1], time: match[2] };
}

/**
 * A session (the parent): its name, description, first and last day (calendar dates) and whether it is public.
 */
export function sessionForm(form: FormData): PersonParsed<NewSessionInput> {
  const problems: FieldErrors = {};
  const startsOn = field(form, 'startsOn');
  const endsOn = field(form, 'endsOn');
  if (startsOn === '') {
    problems.startsOn = 'Pick a first day.';
  }
  if (endsOn === '') {
    problems.endsOn = 'Pick a last day.';
  }
  // The price per child (issue #459): blank means no price. The currency defaults to USD and is read as minor units.
  const price = sessionPriceFrom(form, problems);
  // The discount (issue #459): blank means none. Its value is read against the type the person chose.
  const discount = sessionDiscountFrom(form, problems);
  // The age range a child must fit to buy the session (issue #459). Blank means no limit at that end.
  const ageMin = wholeYearsFrom(form, 'ageMin', problems);
  const ageMax = wholeYearsFrom(form, 'ageMax', problems);

  return withProblems(problems, () =>
    parseWith<NewSessionInput>(NewSessionInputSchema, {
      name: field(form, 'name'),
      description: field(form, 'description'),
      startsOn,
      endsOn,
      // A ticked "Show this session on the public pages" box posts `isPublic=on`; left unticked, the session is not public.
      isPublic: form.get('isPublic') === 'on',
      ...price,
      ...discount,
      ageMin,
      ageMax,
    }),
  );
}

/**
 * The discount a session form posts (issue #459): a type (percentage or amount), its value, and the until date. Blank means no
 * discount. A percentage is a whole number; an amount is read in the price's currency as minor units. Bad text names its field; the
 * rules (range, the price, the start date) are checked by the contract.
 */
function sessionDiscountFrom(
  form: FormData,
  problems: FieldErrors,
): { discountType: 'percentage' | 'amount' | null; discountValue: number | null; discountUntil: string | null } {
  const typed = field(form, 'discountType').trim();
  const rawValue = field(form, 'discountValue').trim();
  const discountUntil = field(form, 'discountUntil').trim() || null;
  if (typed !== '' && typed !== 'percentage' && typed !== 'amount') {
    problems.discountType = 'Choose a percentage or an amount.';

    return { discountType: null, discountValue: null, discountUntil };
  }
  const discountType = typed === 'percentage' || typed === 'amount' ? typed : null;
  if (rawValue === '') {
    return { discountType, discountValue: null, discountUntil };
  }
  if (discountType === 'amount') {
    const currency = field(form, 'priceCurrency').trim().toUpperCase() || DEFAULT_CURRENCY;
    const parsed = parseMoney(rawValue, currency);
    if (!parsed.ok) {
      problems.discountValue = 'Use an amount like 10 or 10.50, with no more decimal places than the currency has.';

      return { discountType, discountValue: null, discountUntil };
    }

    return { discountType, discountValue: parsed.minor, discountUntil };
  }
  if (!/^\d+$/.test(rawValue)) {
    problems.discountValue = 'Use a whole number, such as 10.';

    return { discountType, discountValue: null, discountUntil };
  }

  return { discountType, discountValue: Number(rawValue), discountUntil };
}

/** A whole number of years from a session form. Blank is no limit; other text names its field. */
function wholeYearsFrom(form: FormData, name: string, problems: FieldErrors): number | null {
  const raw = field(form, name).trim();
  if (raw === '') {
    return null;
  }
  if (!/^\d{1,3}$/.test(raw)) {
    problems[name] = 'Use a whole number of years, such as 5.';

    return null;
  }

  return Number(raw);
}

/** The price a session form posts, as minor units and a currency. A blank amount is no price; a bad amount names its field. */
function sessionPriceFrom(
  form: FormData,
  problems: FieldErrors,
): { priceMinor: number | null; priceCurrency: string | null } {
  const amount = field(form, 'priceAmount').trim();
  const currency = field(form, 'priceCurrency').trim().toUpperCase() || DEFAULT_CURRENCY;
  if (amount === '') {
    return { priceMinor: null, priceCurrency: null };
  }
  const parsed = parseMoney(amount, currency);
  if (!parsed.ok) {
    problems.priceAmount =
      parsed.reason === 'range'
        ? 'That price is too large.'
        : 'Use a price like 450 or 450.50, with no more decimal places than the currency has.';

    return { priceMinor: null, priceCurrency: null };
  }

  return { priceMinor: parsed.minor, priceCurrency: currency };
}

/** A session's details as edited (the Edit session dialog): the same fields as a new session. */
export const sessionEditForm = sessionForm;

/** An enrolment. The button pressed decides the waitlist: "waitlist" puts a camper on the list when the session is full. */
export function enrolForm(form: FormData): PersonParsed<EnrolInput> {
  const problems: FieldErrors = {};
  if (field(form, 'camperId') === '') {
    problems.camperId = 'Choose a camper.';
  }
  const reason = field(form, 'overrideReason').trim();

  return withProblems(problems, () =>
    parseWith<EnrolInput>(EnrolInputSchema, {
      classId: field(form, 'classId'),
      camperId: field(form, 'camperId'),
      waitlistIfFull: field(form, 'intent') === 'waitlist',
      ...(reason ? { override: { reason } } : {}),
    }),
  );
}

export function cancelForm(form: FormData): PersonParsed<CancelEnrolmentInput> {
  const note = field(form, 'note').trim();

  return parseWith<CancelEnrolmentInput>(CancelEnrolmentInputSchema, {
    enrolmentId: field(form, 'enrolmentId'),
    ...(note ? { note } : {}),
  });
}
