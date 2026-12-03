/**
 * Scheduling: resources (inventory pools), bookings, camp rules and the conflict report. The rule types are the domain's
 * (`SchedulingRule` in @buxa/domain), so the stored shape and the checked shape cannot drift apart. Times on the wire are ISO
 * instants; the rule windows are epoch milliseconds, as the domain defines them.
 */
import { z } from 'zod';
import type { SchedulingRule } from '@buxa/domain';

const NAME_MAX = 120;
const NOTES_MAX = 500;

/** An ISO 8601 instant with a zone. */
const InstantSchema = z
  .string()
  .refine(value => !Number.isNaN(Date.parse(value)), 'Enter a valid date and time.')
  .refine(value => /(Z|[+-]\d{2}:?\d{2})$/i.test(value), 'Enter a date and time with a time zone.');

/** A resource is a pool of identical units (for example, 12 canoes). `units` is how many the pool holds. */
export const ResourceSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1, 'Enter a name.').max(NAME_MAX, `Keep the name to ${NAME_MAX} characters or fewer.`),
  units: z.number().int('Enter a whole number of units.').positive('A resource holds at least one unit.'),
  notes: z.string().trim().max(NOTES_MAX).optional(),
});
export type Resource = z.infer<typeof ResourceSchema>;

/** The input to create or change a resource (no id; the server assigns it). */
export const ResourceInputSchema = ResourceSchema.omit({ id: true });
export type ResourceInput = z.infer<typeof ResourceInputSchema>;

/** The booking fields shared by a stored booking and a booking input. The end must come after the start. */
const bookingFields = {
  poolId: z.string().uuid(),
  quantity: z.number().int('Enter a whole number of units.').positive('Book at least one unit.'),
  startsAt: InstantSchema,
  endsAt: InstantSchema,
  /** The staff member or person the booking is for, when there is one. */
  personId: z.string().uuid().optional(),
  /** Written when a booking breaks a rule: the reason is saved with it. */
  reason: z.string().trim().max(NOTES_MAX).optional(),
};
const endsAfterStart = {
  message: 'The end must be after the start.',
  path: ['endsAt'],
};

/** One use of a pool's units for a stretch of time. The quantity is a positive whole number of units. */
export const BookingSchema = z
  .object({ id: z.string().uuid(), ...bookingFields })
  .refine(booking => Date.parse(booking.endsAt) > Date.parse(booking.startsAt), endsAfterStart);
export type Booking = z.infer<typeof BookingSchema>;

/** The input to create a booking (no id; the server assigns it and records who made it). */
export const BookingInputSchema = z
  .object(bookingFields)
  .refine(booking => Date.parse(booking.endsAt) > Date.parse(booking.startsAt), endsAfterStart);
export type BookingInput = z.infer<typeof BookingInputSchema>;

/** A window on the rule's clock, in epoch milliseconds, half-open like the domain's Interval. */
const WindowSchema = z
  .object({
    start: z.number().finite(),
    end: z.number().finite(),
  })
  .refine(window => window.start < window.end, { message: 'A window must end after it starts.', path: ['end'] });

/**
 * A camp rule, matching `SchedulingRule` in the domain:
 * - working-hours: at most `maxHours` per camp day for each person.
 * - rest-period: at least `minHours` between one booking and the next for each person.
 * - opening-hours: a resource (`subjectId`) may be booked only inside its `windows`.
 */
export const RuleSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('working-hours'), maxHours: z.number().finite().positive() }),
  z.object({ kind: z.literal('rest-period'), minHours: z.number().finite().nonnegative() }),
  z.object({
    kind: z.literal('opening-hours'),
    subjectId: z.string().uuid(),
    windows: z.array(WindowSchema).min(1, 'Add at least one opening window.'),
  }),
]) satisfies z.ZodType<SchedulingRule>;
export type Rule = z.infer<typeof RuleSchema>;

/** A saved camp rule: the rule plus its id, as the settings screen lists them. */
export const RuleRecordSchema = z.object({ id: z.string().uuid(), rule: RuleSchema });
export type RuleRecord = z.infer<typeof RuleRecordSchema>;

/**
 * One span where a pool's bookings need more units than it has. Times are ISO instants. `usage` is the most units in use during the
 * span and always exceeds `capacity`.
 */
export const ConflictReportSchema = z
  .object({
    poolId: z.string().uuid(),
    startsAt: InstantSchema,
    endsAt: InstantSchema,
    usage: z.number().int().positive(),
    capacity: z.number().int().positive(),
    bookingIds: z.array(z.string().uuid()).min(1),
  })
  .refine(report => Date.parse(report.endsAt) > Date.parse(report.startsAt), endsAfterStart)
  .refine(report => report.usage > report.capacity, {
    message: 'A conflict needs more units in use than the pool holds.',
    path: ['usage'],
  });
export type ConflictReport = z.infer<typeof ConflictReportSchema>;

/** A range of instants, start inclusive and end exclusive. Used to list bookings and to build the conflict report. */
export const ScheduleRangeSchema = z
  .object({ from: InstantSchema, to: InstantSchema })
  .refine(range => Date.parse(range.to) > Date.parse(range.from), {
    message: 'The end must be after the start.',
    path: ['to'],
  });
export type ScheduleRange = z.infer<typeof ScheduleRangeSchema>;

/** A booking listing: a range and, optionally, one pool. */
export const BookingQuerySchema = z
  .object({
    poolId: z.string().uuid().optional(),
    from: InstantSchema,
    to: InstantSchema,
  })
  .refine(query => Date.parse(query.to) > Date.parse(query.from), {
    message: 'The end must be after the start.',
    path: ['to'],
  });
export type BookingQuery = z.infer<typeof BookingQuerySchema>;
