import { formatCampTime } from '@buxa/shared';
import type { ClockFormat } from '@buxa/domain';
import { toLocalDate } from '@buxa/domain';
import type { Class } from '@buxa/contracts';

/**
 * One row per class (a series) from its meeting days, with the schedule already in camp time, so the model converts nothing. Cancelled
 * days are left out, and a class with no day left is left out with them.
 */
export interface ClassRow {
  /** The series id. */
  id: string;
  /** The first day's id, which the class tools act on. */
  classId: string;
  sessionId: string;
  sessionName: string;
  name: string;
  ageRange: Class['ageRange'];
  capacity: number;
  location: string;
  /** Weekdays, Monday first, for example "Mon, Wed". */
  days: string;
  /** Camp time in the person's clock, for example "09:00–10:00". */
  time: string;
  /** First and last meeting, as camp days (YYYY-MM-DD). */
  startsOn: string;
  endsOn: string;
  meetings: number;
  /** How many meetings have nobody teaching them. */
  meetingsWithoutInstructor: number;
  instructorIds: string[];
  /** Empty when no one teaches the class. */
  instructors: Array<{ id: string; name: string }>;
}

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const unique = (values: string[]): string[] => [...new Set(values)];

export function classRows(days: readonly Class[], timeZone: string, clockFormat: ClockFormat): ClassRow[] {
  const weekday = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short' });
  const series = new Map<string, Class[]>();
  for (const day of days) {
    if (day.occurrenceStatus === 'cancelled') {
      continue;
    }
    series.set(day.seriesId, [...(series.get(day.seriesId) ?? []), day]);
  }

  return [...series].map(([id, meetings]) => {
    const inOrder = [...meetings].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    const first = inOrder[0];
    const last = inOrder[inOrder.length - 1];
    const instructors = [...new Map(inOrder.flatMap(m => m.instructors).map(i => [i.id, i])).values()];
    const weekdays = unique(inOrder.map(m => weekday.format(new Date(m.startsAt))));

    return {
      id,
      classId: first.id,
      sessionId: first.sessionId,
      sessionName: first.sessionName,
      name: first.name,
      ageRange: first.ageRange,
      capacity: first.capacity,
      location: unique(inOrder.map(m => m.location)).join(', '),
      days: WEEK.filter(day => weekdays.includes(day)).join(', '),
      time: unique(
        inOrder.map(
          m =>
            `${formatCampTime(m.startsAt, timeZone, clockFormat)}–${formatCampTime(m.endsAt, timeZone, clockFormat)}`,
        ),
      ).join(', '),
      startsOn: toLocalDate(new Date(first.startsAt), timeZone),
      endsOn: toLocalDate(new Date(last.startsAt), timeZone),
      meetings: inOrder.length,
      meetingsWithoutInstructor: inOrder.filter(m => m.instructorIds.length === 0).length,
      instructorIds: unique(inOrder.flatMap(m => m.instructorIds)),
      instructors: instructors.map(i => ({ id: i.id, name: i.name })),
    };
  });
}
