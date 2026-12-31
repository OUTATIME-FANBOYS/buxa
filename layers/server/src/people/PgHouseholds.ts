import { isUuid } from '@buxa/domain';
import {
  HouseholdNotFoundError,
  type HouseholdLinkRecord,
  type HouseholdMemberRecord,
  type HouseholdRecord,
} from './PeopleRepository';
import type { Db } from './pgRows';

interface HouseholdRow {
  id: string;
  name: string;
}
interface MemberRow {
  person_id: string;
  relationship: string;
  is_guardian: boolean;
  can_pickup: boolean;
}

/** The members of several households in one query, grouped by household (each group ordered by person, as membersOf is). */
async function membersOfMany(db: Db, householdIds: readonly string[]): Promise<Map<string, HouseholdMemberRecord[]>> {
  const groups = new Map<string, HouseholdMemberRecord[]>();
  if (householdIds.length === 0) {
    return groups;
  }
  const { rows } = await db.query<MemberRow & { household_id: string }>(
    `SELECT household_id, person_id, relationship, is_guardian, can_pickup
       FROM household_members WHERE household_id = ANY($1::uuid[]) ORDER BY household_id, person_id`,
    [householdIds],
  );
  for (const r of rows) {
    const group = groups.get(r.household_id) ?? [];
    group.push({
      personId: r.person_id,
      relationship: r.relationship,
      isGuardian: r.is_guardian,
      canPickup: r.can_pickup,
    });
    groups.set(r.household_id, group);
  }

  return groups;
}

/** Households with their members, loaded with one members query however many households there are. */
async function withMembersMany(db: Db, rows: readonly HouseholdRow[]): Promise<HouseholdRecord[]> {
  const members = await membersOfMany(
    db,
    rows.map(r => r.id),
  );

  return rows.map(r => ({ id: r.id, name: r.name, members: members.get(r.id) ?? [] }));
}

export async function getHousehold(db: Db, id: string): Promise<HouseholdRecord | null> {
  if (!isUuid(id)) {
    return null;
  }
  const { rows } = await db.query<HouseholdRow>('SELECT id, name FROM households WHERE id = $1', [id]);
  const row = rows[0];

  if (!row) {
    return null;
  }

  const [household] = await withMembersMany(db, [row]);

  return household;
}

export async function requireHousehold(db: Db, id: string): Promise<HouseholdRecord> {
  const household = await getHousehold(db, id);
  if (!household) {
    throw new HouseholdNotFoundError();
  }

  return household;
}

export async function listHouseholds(db: Db): Promise<HouseholdRecord[]> {
  const { rows } = await db.query<HouseholdRow>('SELECT id, name FROM households ORDER BY name, id');

  return withMembersMany(db, rows);
}

export async function householdsWith(db: Db, personIds: readonly string[]): Promise<HouseholdRecord[]> {
  const ids = personIds.filter(isUuid);
  if (ids.length === 0) {
    return [];
  }
  const { rows } = await db.query<HouseholdRow>(
    `SELECT h.id, h.name FROM households h
      WHERE EXISTS (SELECT 1 FROM household_members hm WHERE hm.household_id = h.id AND hm.person_id = ANY($1::uuid[]))
      ORDER BY h.name, h.id`,
    [ids],
  );

  return withMembersMany(db, rows);
}

export const householdsOf = (db: Db, personId: string): Promise<HouseholdRecord[]> => householdsWith(db, [personId]);

export async function insertHousehold(db: Db, orgId: string, name: string): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    'INSERT INTO households (org_id, name) VALUES ($1, $2) RETURNING id',
    [orgId, name],
  );

  return rows[0].id;
}

export async function upsertMember(db: Db, orgId: string, link: HouseholdLinkRecord): Promise<void> {
  await db.query(
    `INSERT INTO household_members (org_id, household_id, person_id, relationship, is_guardian, can_pickup)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (household_id, person_id) DO UPDATE
       SET relationship = EXCLUDED.relationship, is_guardian = EXCLUDED.is_guardian, can_pickup = EXCLUDED.can_pickup`,
    [orgId, link.householdId, link.personId, link.relationship, link.isGuardian, link.canPickup],
  );
}

/** True when a link was removed. */
export async function deleteMember(db: Db, householdId: string, personId: string): Promise<boolean> {
  const { rowCount } = await db.query('DELETE FROM household_members WHERE household_id = $1 AND person_id = $2', [
    householdId,
    personId,
  ]);

  return rowCount === 1;
}
