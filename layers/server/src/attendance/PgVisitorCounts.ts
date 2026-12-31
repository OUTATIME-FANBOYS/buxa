import type { CampRole, LocalDate } from '@buxa/domain';
import type { Db } from '../people/pgRows';
import type { DayVisitors, OnSiteCounts, VisitorWindow } from './AttendanceRepository';

/**
 * isMinor in SQL, for the person `p` and the camp day in parameter `day`: by date of birth, else by the camper role. The contract
 * test holds it to the domain rule.
 */
const isMinorSql = (day: string): string => `CASE
  WHEN p.date_of_birth IS NOT NULL THEN p.date_of_birth > (${day}::date - interval '18 years')
  ELSE EXISTS (SELECT 1 FROM person_roles c WHERE c.person_id = p.id AND c.role = 'camper')
END`;

export async function visitorDayRows(db: Db, window: VisitorWindow): Promise<DayVisitors[]> {
  const { rows } = await db.query<DayVisitors>(
    // Each person is looked up once, not once per visit: row-level security is checked for every row a query reads.
    `WITH visitor AS MATERIALIZED (
       SELECT DISTINCT (checked_in_at AT TIME ZONE $3)::date AS day, person_id
         FROM check_ins
        WHERE checked_in_at BETWEEN $1 AND $2
     ), minor AS MATERIALIZED (
       SELECT p.id FROM people p
        WHERE p.id IN (SELECT person_id FROM visitor) AND ${isMinorSql('$4')}
     )
     SELECT to_char(v.day, 'YYYY-MM-DD') AS date, count(*)::int AS count, count(m.id)::int AS minors
       FROM visitor v
       LEFT JOIN minor m ON m.id = v.person_id
      GROUP BY v.day
      ORDER BY v.day`,
    [window.from, window.to, window.timeZone, window.today],
  );

  return rows;
}

export async function onSiteCountRow(db: Db, today: LocalDate, staffRoles: readonly CampRole[]): Promise<OnSiteCounts> {
  const { rows } = await db.query<OnSiteCounts>(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE ${isMinorSql('$1')})::int AS minors,
            count(*) FILTER (WHERE EXISTS (
              SELECT 1 FROM person_roles r WHERE r.person_id = p.id AND r.role = ANY($2::text[])))::int AS staff
       FROM check_ins ci
       JOIN people p ON p.id = ci.person_id
      WHERE ci.checked_out_at IS NULL`,
    [today, [...staffRoles]],
  );

  return rows[0];
}
