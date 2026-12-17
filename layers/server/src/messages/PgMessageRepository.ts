import type { Pool } from 'pg';
import { withOrg } from '@buxa/db';
import type { Actor, CampMessage, MessageAudience } from '@buxa/domain';
import { recordAudit } from '../shared/audit/recordAudit';
import type { MessageRepository, MessageViewerContext, NewCampMessage } from './MessageRepository';

/*
 * The Postgres adapter. Every call runs through withOrg as the signed-in user, so row-level security (migration 0035) decides what
 * is read and written. The insert and its audit row share one transaction, so a rolled-back post leaves no audit row behind.
 */

interface MessageRow {
  id: string;
  org_id: string;
  title: string;
  body: string;
  audience_kind: 'role' | 'class';
  audience_value: string;
  created_at: Date | string;
  author_user_id: string | null;
}

const COLUMNS = 'id, org_id, title, body, audience_kind, audience_value, created_at, author_user_id';

const audienceOf = (kind: 'role' | 'class', value: string): MessageAudience =>
  kind === 'role' ? { kind, value: value as 'instructor' | 'guardian' } : { kind, value };

const toMessage = (row: MessageRow): CampMessage => ({
  id: row.id,
  orgId: row.org_id,
  title: row.title,
  body: row.body,
  audience: audienceOf(row.audience_kind, row.audience_value),
  createdAt: new Date(row.created_at).toISOString(),
  authorUserId: row.author_user_id,
});

export class PgMessageRepository implements MessageRepository {
  constructor(private readonly pool: Pool) {}

  async viewerContext(actor: Actor): Promise<MessageViewerContext> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const { rows } = await db.query<{ is_guardian: boolean; class_ids: string[] }>(
        'SELECT is_guardian, class_ids FROM public.camp_message_viewer($1)',
        [actor.orgId],
      );

      return { guardian: rows[0]?.is_guardian === true, classIds: rows[0]?.class_ids ?? [] };
    });
  }

  async listMessages(actor: Actor): Promise<CampMessage[]> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const { rows } = await db.query<MessageRow>(
        `SELECT ${COLUMNS} FROM public.camp_messages ORDER BY created_at DESC, id DESC`,
      );

      return rows.map(toMessage);
    });
  }

  async insertMessage(actor: Actor, input: NewCampMessage): Promise<CampMessage> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const { rows } = await db.query<MessageRow>(
        `INSERT INTO public.camp_messages (org_id, title, body, audience_kind, audience_value, author_user_id)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${COLUMNS}`,
        [actor.orgId, input.title, input.body, input.audience.kind, input.audience.value, actor.userId],
      );
      const message = toMessage(rows[0]);
      await recordAudit(db, {
        actor: { userId: actor.userId, orgId: actor.orgId },
        action: 'message.post',
        entity: 'camp_message',
        entityId: message.id,
        data: { audienceKind: input.audience.kind, audienceValue: input.audience.value },
      });

      return message;
    });
  }

  async lastSeenAt(actor: Actor): Promise<string | null> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const { rows } = await db.query<{ last_seen_at: Date | string }>(
        'SELECT last_seen_at FROM public.camp_message_reads WHERE org_id = $1 AND user_id = $2',
        [actor.orgId, actor.userId],
      );

      return rows[0] ? new Date(rows[0].last_seen_at).toISOString() : null;
    });
  }

  async markRead(actor: Actor, at: string): Promise<void> {
    await withOrg(this.pool, actor.userId, actor.orgId, async db => {
      await db.query(
        `INSERT INTO public.camp_message_reads (org_id, user_id, last_seen_at) VALUES ($1, $2, $3)
         ON CONFLICT (org_id, user_id) DO UPDATE
           SET last_seen_at = GREATEST(public.camp_message_reads.last_seen_at, EXCLUDED.last_seen_at)`,
        [actor.orgId, actor.userId, at],
      );
    });
  }
}
