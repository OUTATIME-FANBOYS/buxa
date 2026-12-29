import { isUuid } from '@buxa/domain';
import type { Class, InstructorWindow, Series } from '@buxa/contracts';
import { type Db } from '../people/pgRows';
import { CLASS_COLUMNS, CLASS_FROM, toAgeRange, toClass, type ClassRow } from './PgClassQueries';

/**
 * One row per series. The clock times are read from its first day in camp time, the days from its first and last day, and the
 * counts from its days. The instructors are the first day's (a series' days share one instructor set, see updateSeries). Seats and
 * the waitlist are counted per series, so they are read in the same statement as the rest.
 */
interface SeriesRow {
  class_id: string;
  session_id: string;
  session_name: string;
  name: string;
  age_min: number | null;
  age_max: number | null;
  capacity: number;
  location: string;
  weekdays: number[];
  first_day: string;
  last_day: string;
  starts_local: string;
  ends_local: string;
  start_time: string;
  end_time: string;
  occurrence_count: number;
  active_count: number;
  anchor_id: string;
  seats_taken: number;
  waitlisted: number;
  instructors: { id: string; name: string }[];
  instructor_windows: InstructorWindow[];
}

const SERIES_SELECT = `
  SELECT cs.id AS class_id, p.id AS session_id, p.name AS session_name, cs.name, cs.age_min, cs.age_max,
         cs.capacity, cs.location, cs.weekdays,
         to_char(first_day.starts_at AT TIME ZONE o.timezone, 'YYYY-MM-DD') AS first_day,
         to_char(last_day.starts_at AT TIME ZONE o.timezone, 'YYYY-MM-DD') AS last_day,
         to_char(cs.series_starts_at AT TIME ZONE o.timezone, 'YYYY-MM-DD"T"HH24:MI') AS starts_local,
         to_char(cs.series_ends_at AT TIME ZONE o.timezone, 'YYYY-MM-DD"T"HH24:MI') AS ends_local,
         to_char(first_day.starts_at AT TIME ZONE o.timezone, 'HH24:MI') AS start_time,
         to_char(first_day.ends_at AT TIME ZONE o.timezone, 'HH24:MI') AS end_time,
         counts.occurrence_count, counts.active_count,
         anchor.id AS anchor_id,
         series_seats_taken(cs.id) AS seats_taken,
         (SELECT count(*)::int FROM enrolments e WHERE e.class_id = cs.id AND e.status = 'waitlisted') AS waitlisted,
         COALESCE((SELECT json_agg(json_build_object('id', i.id::text, 'name', trim(i.given_name || ' ' || i.family_name))
                                    ORDER BY i.given_name, i.family_name, i.id)
                     FROM session_instructors si JOIN people i ON i.id = si.person_id
                    WHERE si.class_meeting_id = first_day.id), '[]'::json) AS instructors,
         COALESCE((SELECT json_agg(json_build_object('personId', w.person_id::text, 'startsOn', w.starts_on, 'endsOn', w.ends_on)
                                    ORDER BY w.person_id)
                     FROM class_instructor_windows w WHERE w.class_id = cs.id), '[]'::json) AS instructor_windows
    FROM classes cs
    JOIN sessions p ON p.id = cs.session_id AND p.org_id = cs.org_id
    JOIN orgs o ON o.id = cs.org_id
    JOIN LATERAL (SELECT s.id, s.starts_at, s.ends_at FROM class_meetings s
                   WHERE s.class_id = cs.id ORDER BY s.starts_at, s.id LIMIT 1) first_day ON true
    JOIN LATERAL (SELECT s.starts_at FROM class_meetings s
                   WHERE s.class_id = cs.id ORDER BY s.starts_at DESC, s.id DESC LIMIT 1) last_day ON true
    JOIN LATERAL (SELECT count(*)::int AS occurrence_count,
                         count(*) FILTER (WHERE s.status = 'active')::int AS active_count
                    FROM class_meetings s WHERE s.class_id = cs.id) counts ON true
    JOIN LATERAL (SELECT s.id FROM class_meetings s WHERE s.class_id = cs.id
                   ORDER BY (s.status = 'active') DESC, s.starts_at, s.id LIMIT 1) anchor ON true`;

function toSeries(row: SeriesRow): Series {
  return {
    id: row.class_id,
    sessionId: row.session_id,
    sessionName: row.session_name,
    name: row.name,
    ageRange: toAgeRange(row.age_min, row.age_max),
    capacity: row.capacity,
    location: row.location,
    weekdays: row.weekdays,
    startTime: row.start_time,
    endTime: row.end_time,
    firstDay: row.first_day,
    lastDay: row.last_day,
    startsLocal: row.starts_local,
    endsLocal: row.ends_local,
    occurrenceCount: row.occurrence_count,
    activeOccurrenceCount: row.active_count,
    anchorClassId: row.anchor_id,
    instructorIds: row.instructors.map(i => i.id),
    instructors: row.instructors.map(i => ({ id: i.id, name: i.name })),
    ...(row.instructor_windows.length > 0 && { instructorWindows: row.instructor_windows }),
    seatsTaken: row.seats_taken,
    waitlisted: row.waitlisted,
  };
}

export async function listSeriesRows(db: Db, sessionId: string): Promise<Series[]> {
  const { rows } = await db.query<SeriesRow>(
    `${SERIES_SELECT} WHERE cs.session_id = $1 ORDER BY first_day.starts_at, cs.id`,
    [sessionId],
  );

  return rows.map(toSeries);
}

export async function getSeriesRow(db: Db, seriesId: string): Promise<Series | null> {
  if (!isUuid(seriesId)) {
    return null;
  }
  const { rows } = await db.query<SeriesRow>(`${SERIES_SELECT} WHERE cs.id = $1`, [seriesId]);

  return rows[0] ? toSeries(rows[0]) : null;
}

/**
 * The names of the people with an active place on a series: an enrolment that is not cancelled, a hold that is neither released nor
 * expired (named for its household, which is what a hold records), and a registration that is not withdrawn. Each name once, in the
 * order the places were taken. Read only; the edit refusal names them.
 */
export async function listSeriesHolderNames(db: Db, seriesId: string): Promise<string[]> {
  const { rows } = await db.query<{ name: string }>(
    `SELECT x.name FROM (
       SELECT trim(p.given_name || ' ' || p.family_name) AS name, e.created_at AS at
         FROM enrolments e JOIN people p ON p.id = e.person_id AND p.org_id = e.org_id
        WHERE e.class_id = $1 AND e.status <> 'cancelled'
       UNION ALL
       SELECT hh.name, h.created_at
         FROM seat_holds h JOIN households hh ON hh.id = h.household_id AND hh.org_id = h.org_id
        WHERE h.class_id = $1 AND h.released_at IS NULL AND h.expires_at > now()
       UNION ALL
       SELECT trim(p.given_name || ' ' || p.family_name), rc.created_at
         FROM registration_classes rc
         JOIN registrations r ON r.id = rc.registration_id AND r.org_id = rc.org_id
         JOIN people p ON p.id = rc.person_id AND p.org_id = rc.org_id
        WHERE rc.class_id = $1 AND r.status <> 'withdrawn'
     ) x
     GROUP BY x.name
     ORDER BY min(x.at), x.name`,
    [seriesId],
  );

  return rows.map(r => r.name);
}

/** Every day of a series, in order, active and cancelled alike (the series page's list). */
export async function listSeriesDayRows(db: Db, seriesId: string): Promise<Class[]> {
  const { rows } = await db.query<ClassRow>(
    `SELECT ${CLASS_COLUMNS} ${CLASS_FROM} WHERE s.class_id = $1 ORDER BY s.starts_at, s.id`,
    [seriesId],
  );

  return rows.map(toClass);
}
