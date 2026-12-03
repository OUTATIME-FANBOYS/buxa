import type { Actor } from '@buxa/domain';
import type { Booking, Resource, ResourceInput, Rule, RuleRecord } from '@buxa/contracts';
import { recordAudit } from '../shared/audit/recordAudit';
import type { Db } from '../people/pgRows';
import { RuleNotFoundError } from './errors';
import { lockPool, requireRule, toBooking, toPool, toRuleRecord } from './PgSchedulingRows';
import type { NewBooking } from './SchedulingRepository';

/*
 * The writes for pools, rules and bookings. Each runs inside the caller's transaction and writes its audit entry there too. The
 * booking insert is the last step of the checked booking (PgSchedulingBookings.ts), after the pool lock and the checks.
 */

export async function insertPool(db: Db, actor: Actor, input: ResourceInput): Promise<Resource> {
  const { rows } = await db.query<{ id: string; name: string; units: number; notes: string | null }>(
    `INSERT INTO scheduling_pools (org_id, name, units, notes) VALUES ($1, $2, $3, $4) RETURNING id, name, units, notes`,
    [actor.orgId, input.name, input.units, input.notes ?? null],
  );
  const pool = toPool(rows[0]);
  await recordAudit(db, {
    actor,
    action: 'pool.create',
    entity: 'pool',
    entityId: pool.id,
    data: { name: pool.name, units: pool.units },
  });

  return pool;
}

export async function updatePoolRow(db: Db, actor: Actor, poolId: string, input: ResourceInput): Promise<Resource> {
  await lockPool(db, poolId);
  const { rows } = await db.query<{ id: string; name: string; units: number; notes: string | null }>(
    `UPDATE scheduling_pools SET name = $2, units = $3, notes = $4 WHERE id = $1 RETURNING id, name, units, notes`,
    [poolId, input.name, input.units, input.notes ?? null],
  );
  const pool = toPool(rows[0]);
  await recordAudit(db, {
    actor,
    action: 'pool.update',
    entity: 'pool',
    entityId: pool.id,
    data: { name: pool.name, units: pool.units },
  });

  return pool;
}

/** The kind and the params, as stored. The params are the rule without its kind. */
function storedShape(rule: Rule): { kind: string; params: Record<string, unknown> } {
  const { kind, ...params } = rule;

  return { kind, params };
}

export async function insertRule(db: Db, actor: Actor, rule: Rule): Promise<RuleRecord> {
  const stored = storedShape(rule);
  const { rows } = await db.query<{ id: string; kind: string; params: Record<string, unknown> }>(
    `INSERT INTO scheduling_rules (org_id, kind, params, created_by) VALUES ($1, $2, $3, $4) RETURNING id, kind, params`,
    [actor.orgId, stored.kind, JSON.stringify(stored.params), actor.userId],
  );
  const record = toRuleRecord(rows[0]);
  await recordAudit(db, {
    actor,
    action: 'rule.create',
    entity: 'rule',
    entityId: record.id,
    data: { kind: stored.kind },
  });

  return record;
}

export async function updateRuleRow(db: Db, actor: Actor, ruleId: string, rule: Rule): Promise<RuleRecord> {
  const stored = storedShape(rule);
  const { rows } = await db.query<{ id: string; kind: string; params: Record<string, unknown> }>(
    `UPDATE scheduling_rules SET kind = $2, params = $3, updated_at = now() WHERE id = $1 RETURNING id, kind, params`,
    [ruleId, stored.kind, JSON.stringify(stored.params)],
  );
  if (rows.length === 0) {
    throw new RuleNotFoundError();
  }
  const record = toRuleRecord(rows[0]);
  await recordAudit(db, {
    actor,
    action: 'rule.update',
    entity: 'rule',
    entityId: record.id,
    data: { kind: stored.kind },
  });

  return record;
}

export async function deleteRuleRow(db: Db, actor: Actor, ruleId: string): Promise<void> {
  await requireRule(db, ruleId);
  await db.query(`DELETE FROM scheduling_rules WHERE id = $1`, [ruleId]);
  await recordAudit(db, { actor, action: 'rule.delete', entity: 'rule', entityId: ruleId, data: {} });
}

export async function insertBookingRow(db: Db, actor: Actor, booking: NewBooking): Promise<Booking> {
  const { rows } = await db.query<{
    id: string;
    pool_id: string;
    quantity: number;
    starts_at: Date;
    ends_at: Date;
    person_id: string | null;
    reason: string | null;
  }>(
    `INSERT INTO scheduling_bookings (id, org_id, pool_id, quantity, starts_at, ends_at, person_id, reason, created_by)
     VALUES ($1, $2, $3, $4, $5::timestamptz, $6::timestamptz, $7, $8, $9)
     RETURNING id, pool_id, quantity, starts_at, ends_at, person_id, reason`,
    [
      booking.id,
      actor.orgId,
      booking.poolId,
      booking.quantity,
      booking.startsAt,
      booking.endsAt,
      booking.personId ?? null,
      booking.reason !== undefined && booking.reason.length > 0 ? booking.reason : null,
      actor.userId,
    ],
  );
  const saved = toBooking(rows[0]);
  await recordAudit(db, {
    actor,
    action: 'booking.create',
    entity: 'booking',
    entityId: saved.id,
    data: {
      poolId: saved.poolId,
      personId: saved.personId ?? null,
      quantity: saved.quantity,
      startsAt: saved.startsAt,
      endsAt: saved.endsAt,
      reason: saved.reason ?? null,
    },
  });

  return saved;
}
