import type { Actor } from '@buxa/domain';
import { recordAudit } from '../shared/audit/recordAudit';
import type { Db } from '../people/pgRows';
import { GroupInUseError, GroupNotFoundError, RoomInUseError, RoomNotFoundError } from './errors';

/*
 * Deleting a group or a room. Each runs inside the caller's transaction and writes its audit entry there too. The row is locked first,
 * then refused when any assignment refers to it (active or ended): an ended placement is history the camp keeps, so its group or room
 * stays too. The foreign keys on assignments are the backstop; this check gives the person a reason instead of a database error.
 */

export async function deleteGroupRow(db: Db, actor: Actor, groupId: string): Promise<void> {
  const { rows } = await db.query<{ session_id: string; name: string }>(
    `SELECT session_id, name FROM groups WHERE id = $1 FOR UPDATE`,
    [groupId],
  );
  if (rows.length === 0) {
    throw new GroupNotFoundError();
  }
  const used = await db.query(`SELECT 1 FROM assignments WHERE group_id = $1 LIMIT 1`, [groupId]);
  if (used.rows.length > 0) {
    throw new GroupInUseError();
  }
  await db.query(`DELETE FROM groups WHERE id = $1`, [groupId]);
  await recordAudit(db, {
    actor,
    action: 'group.delete',
    entity: 'group',
    entityId: groupId,
    data: { sessionId: rows[0].session_id, name: rows[0].name },
  });
}

export async function deleteRoomRow(db: Db, actor: Actor, roomId: string): Promise<void> {
  const { rows } = await db.query<{ session_id: string; name: string }>(
    `SELECT session_id, name FROM rooms WHERE id = $1 FOR UPDATE`,
    [roomId],
  );
  if (rows.length === 0) {
    throw new RoomNotFoundError();
  }
  const used = await db.query(`SELECT 1 FROM assignments WHERE room_id = $1 LIMIT 1`, [roomId]);
  if (used.rows.length > 0) {
    throw new RoomInUseError();
  }
  await db.query(`DELETE FROM rooms WHERE id = $1`, [roomId]);
  await recordAudit(db, {
    actor,
    action: 'room.delete',
    entity: 'room',
    entityId: roomId,
    data: { sessionId: rows[0].session_id, name: rows[0].name },
  });
}
