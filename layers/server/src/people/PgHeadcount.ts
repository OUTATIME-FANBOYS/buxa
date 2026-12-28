import type { CampRole, LocalDate } from '@buxa/domain';
import type { Db } from './pgRows';
import type { Headcount } from './PeopleRepository';

interface HeadcountRow {
  people: number;
  staff: number;
  valid: number;
  not_started: number;
  expired: number;
}

/**
 * One row of totals. A person's status follows personAccess: a current membership first, then one still to come, then one that
 * ended. Revoked memberships count for nothing.
 */
export async function headcountRow(db: Db, today: LocalDate, staffRoles: readonly CampRole[]): Promise<Headcount> {
  const { rows } = await db.query<HeadcountRow>(
    `WITH status AS (
       SELECT person_id,
              bool_or($1::date BETWEEN starts_on AND ends_on) AS valid,
              bool_or(starts_on > $1::date) AS upcoming,
              bool_or(ends_on < $1::date) AS ended
         FROM memberships
        WHERE revoked_at IS NULL
        GROUP BY person_id
     )
     SELECT count(*)::int AS people,
            count(*) FILTER (WHERE EXISTS (
              SELECT 1 FROM person_roles r WHERE r.person_id = p.id AND r.role = ANY($2::text[])))::int AS staff,
            count(*) FILTER (WHERE s.valid)::int AS valid,
            count(*) FILTER (WHERE NOT s.valid AND s.upcoming)::int AS not_started,
            count(*) FILTER (WHERE NOT s.valid AND NOT s.upcoming AND s.ended)::int AS expired
       FROM people p
       LEFT JOIN status s ON s.person_id = p.id
      WHERE p.archived_at IS NULL`,
    [today, [...staffRoles]],
  );
  const row = rows[0];

  return {
    people: row.people,
    staff: row.staff,
    membership: {
      valid: row.valid,
      notStarted: row.not_started,
      expired: row.expired,
      none: row.people - row.valid - row.not_started - row.expired,
    },
  };
}
