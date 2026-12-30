import { classAgesOutsideSession, findClash, formatClash, planSeries } from '@buxa/domain';
import {
  NewSeriesInputSchema,
  NewSessionInputSchema,
  type NewSeriesInput,
  type NewSessionInput,
  type PlanCheck,
  type PlanInput,
  type PlanMissing,
} from '@buxa/contracts';
import { assertNoLocationClash, type ExistingPlace } from '../classes/locationClash';

/**
 * The checks on a plan, without touching storage. The rules are the ones the New session and New class forms use: the same schemas,
 * planSeries, the location clash rule, the instructor clash rule and the session age rule. A class with no instructor is a warning
 * only.
 */

export interface Instructor {
  id: string;
  name: string;
}

/** A class day already in the camp, with who teaches it. */
export type ExistingDay = ExistingPlace & { instructorIds: readonly string[] };

export interface PlanContext {
  timeZone: string;
  instructors: readonly Instructor[];
  sessionNames: readonly string[];
  existing: readonly ExistingDay[];
}

export interface PlanResult {
  /** The plan with instructor names resolved to ids. */
  input: PlanInput;
  checks: PlanCheck[];
  missing: PlanMissing[];
  /** What would be saved. Null while there is a blocker. */
  records: { session: NewSessionInput; series: NewSeriesInput[] } | null;
}

export const hasBlocker = (checks: readonly PlanCheck[]): boolean => checks.some(check => check.status === 'blocker');

function messageOf(error: { issues: Array<{ message: string }> }): string {
  return error.issues[0]?.message ?? 'That value is not valid.';
}

export function checkPlan(plan: PlanInput, context: PlanContext): PlanResult {
  const checks: PlanCheck[] = [];
  const missing: PlanMissing[] = [];
  const need = (value: unknown, field: string, label: string, classIndex?: number) => {
    if (value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) {
      missing.push({ field, label, classIndex });
      checks.push({ kind: 'required', status: 'blocker', message: `${label} is missing.`, classIndex });
    }
  };

  need(plan.name, 'name', 'Session name');
  need(plan.startDate, 'startDate', 'First day');
  need(plan.endDate, 'endDate', 'Last day');

  const session = NewSessionInputSchema.safeParse({
    name: plan.name ?? '',
    startsOn: plan.startDate ?? '',
    endsOn: plan.endDate ?? '',
    ageMin: plan.ageMin ?? null,
    ageMax: plan.ageMax ?? null,
  });
  if (missing.length === 0 && !session.success) {
    checks.push({ kind: 'session', status: 'blocker', message: messageOf(session.error) });
  }
  const name = plan.name?.trim().toLowerCase();
  if (name && context.sessionNames.some(taken => taken.trim().toLowerCase() === name)) {
    checks.push({ kind: 'session', status: 'blocker', message: `There is already a session called "${plan.name}".` });
  }

  const classes = plan.classes.map(entry => {
    if (entry.instructorId !== undefined || !entry.instructor) {
      return entry;
    }
    const found = context.instructors.find(i => i.name.toLowerCase() === entry.instructor?.toLowerCase());

    return found ? { ...entry, instructorId: found.id } : entry;
  });

  const series: NewSeriesInput[] = [];
  const planned: ExistingDay[] = [...context.existing];
  classes.forEach((entry, classIndex) => {
    const label = entry.name || `Class ${classIndex + 1}`;
    const before = missing.length;
    need(entry.name, 'name', `${label}: name`, classIndex);
    need(entry.days, 'days', `${label}: days`, classIndex);
    need(entry.startTime, 'startTime', `${label}: start time`, classIndex);
    need(entry.endTime, 'endTime', `${label}: end time`, classIndex);
    need(entry.room, 'room', `${label}: room`, classIndex);
    need(entry.places, 'places', `${label}: places`, classIndex);
    const ageMin = entry.ageMin ?? plan.ageMin;
    const ageMax = entry.ageMax ?? plan.ageMax;
    need(ageMin, 'ageMin', `${label}: youngest age`, classIndex);
    need(ageMax, 'ageMax', `${label}: oldest age`, classIndex);

    const instructor = context.instructors.find(i => i.id === entry.instructorId);
    if (!instructor) {
      missing.push({ field: 'instructorId', label: `${label}: instructor`, classIndex });
      checks.push({
        kind: 'instructor',
        status: 'warning',
        message:
          entry.instructor || entry.instructorId
            ? `${label}: no instructor called "${entry.instructor ?? entry.instructorId}".`
            : `${label} needs an instructor.`,
        classIndex,
      });
    }
    if (missing.slice(before).some(m => m.field !== 'instructorId') || !plan.startDate || !plan.endDate) {
      return;
    }

    const record = NewSeriesInputSchema.safeParse({
      name: entry.name,
      ageRange: { minAge: ageMin, maxAge: ageMax },
      capacity: entry.places,
      location: entry.room,
      instructorIds: instructor ? [instructor.id] : [],
      weekdays: entry.days,
      startsAt: `${plan.startDate}T${entry.startTime}`,
      endsAt: `${plan.endDate}T${entry.endTime}`,
    });
    if (!record.success) {
      checks.push({
        kind: record.error.issues[0]?.path[0] === 'capacity' ? 'capacity' : 'required',
        status: 'blocker',
        message: `${label}: ${messageOf(record.error)}`,
        classIndex,
      });

      return;
    }
    const days = planSeries(
      { weekdays: record.data.weekdays, startsLocal: record.data.startsAt, endsLocal: record.data.endsAt },
      context.timeZone,
    );
    if (!days.ok) {
      checks.push({ kind: 'required', status: 'blocker', message: `${label}: ${days.message}`, classIndex });

      return;
    }
    const ages = classAgesOutsideSession(record.data.ageRange, {
      ageMin: plan.ageMin ?? null,
      ageMax: plan.ageMax ?? null,
    });
    checks.push(
      ages
        ? { kind: 'ages', status: 'blocker', message: `${label}: ${ages}`, classIndex }
        : { kind: 'ages', status: 'ok', message: `${label}: ages are within the session's ages.`, classIndex },
    );

    const occurrences = days.series.occurrences;
    try {
      assertNoLocationClash(
        { name: record.data.name, location: record.data.location },
        occurrences,
        planned,
        context.timeZone,
      );
      checks.push({ kind: 'room', status: 'ok', message: `${label}: ${record.data.location} is free.`, classIndex });
    } catch (error) {
      checks.push({
        kind: 'room',
        status: 'blocker',
        message: error instanceof Error ? error.message : `${label}: the room is taken.`,
        classIndex,
      });
    }

    if (instructor) {
      const taught = planned.filter(other => other.instructorIds.includes(instructor.id));
      const busy = occurrences.map(o => findClash(o, taught)).find(clash => clash !== null);
      checks.push(
        busy
          ? {
              kind: 'instructor',
              status: 'blocker',
              message: `${label}: ${instructor.name} also teaches ${busy.className} (${formatClash(busy, context.timeZone)}).`,
              classIndex,
            }
          : { kind: 'instructor', status: 'ok', message: `${label}: ${instructor.name} is free.`, classIndex },
      );
    }

    series.push(record.data);
    planned.push(
      ...occurrences.map(o => ({
        startsAt: o.startsAt,
        endsAt: o.endsAt,
        location: record.data.location,
        className: record.data.name,
        instructorIds: record.data.instructorIds,
      })),
    );
  });

  return {
    input: { ...plan, classes },
    checks,
    missing,
    records:
      !hasBlocker(checks) && session.success && series.length === classes.length
        ? { session: session.data, series }
        : null,
  };
}
