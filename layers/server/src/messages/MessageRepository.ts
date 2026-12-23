import type { Actor, CampMessage, MessageAudience } from '@buxa/domain';

/*
 * The storage port for camp messages. The Postgres adapter (PgMessageRepository) runs every call through withOrg, so row-level
 * security applies. The in-memory adapter below is for tests and enforces the same rules the service relies on: it is scoped to the
 * actor's camp and writes the same audit entry the database path writes.
 */

export interface NewCampMessage {
  title: string;
  body: string;
  audience: MessageAudience;
}

/** What the viewer is, for audience matching, beyond the Actor: whether they are a guardian, and the classes they teach. */
export interface MessageViewerContext {
  guardian: boolean;
  classIds: string[];
}

/** One audit entry a post writes. It carries the audience, never the title or the body. */
export interface MessageAuditEntry {
  orgId: string;
  actorUserId: string | null;
  action: 'message.post';
  entity: 'camp_message';
  entityId: string;
  data: { audienceKind: string; audienceValue: string };
}

export interface MessageRepository {
  /** Guardian status and assigned classes of the signed-in user in the actor's camp. */
  viewerContext(actor: Actor): Promise<MessageViewerContext>;
  /** Every message the database lets the actor read in their camp, newest first. The caller filters by audience. */
  listMessages(actor: Actor): Promise<CampMessage[]>;
  /** Inserts a message and its audit entry in one transaction. */
  insertMessage(actor: Actor, input: NewCampMessage): Promise<CampMessage>;
  /** When the actor last opened the home, or null if they never have. */
  lastSeenAt(actor: Actor): Promise<string | null>;
  /** Records that the actor has seen messages up to `at`. Never moves the time backwards. */
  markRead(actor: Actor, at: string): Promise<void>;
}

export interface InMemoryMessageRepositoryOptions {
  /** Viewer context per user id. A user not listed has no guardian link and no classes. */
  viewers?: Record<string, MessageViewerContext>;
  /** Clock for created_at. */
  now?: () => Date;
}

/** An in-memory adapter for tests. Scoped to the actor's camp, like row-level security. */
export class InMemoryMessageRepository implements MessageRepository {
  readonly audit: MessageAuditEntry[] = [];
  private readonly messages: CampMessage[] = [];
  private readonly seen = new Map<string, string>();
  private nextId = 1;
  private readonly viewers: Record<string, MessageViewerContext>;
  private readonly now: () => Date;

  constructor(options: InMemoryMessageRepositoryOptions = {}) {
    this.viewers = options.viewers ?? {};
    this.now = options.now ?? (() => new Date());
  }

  async viewerContext(actor: Actor): Promise<MessageViewerContext> {
    const found = this.viewers[actor.userId];

    return found ? { guardian: found.guardian, classIds: [...found.classIds] } : { guardian: false, classIds: [] };
  }

  async listMessages(actor: Actor): Promise<CampMessage[]> {
    return this.messages
      .filter(m => m.orgId === actor.orgId)
      .map(m => ({ ...m, audience: { ...m.audience } }))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  async insertMessage(actor: Actor, input: NewCampMessage): Promise<CampMessage> {
    const message: CampMessage = {
      id: `message-${this.nextId++}`,
      orgId: actor.orgId,
      title: input.title,
      body: input.body,
      audience: { ...input.audience },
      createdAt: this.now().toISOString(),
      authorUserId: actor.userId,
    };
    this.messages.push(message);
    this.audit.push({
      orgId: actor.orgId,
      actorUserId: actor.userId,
      action: 'message.post',
      entity: 'camp_message',
      entityId: message.id,
      data: { audienceKind: input.audience.kind, audienceValue: input.audience.value },
    });

    return { ...message, audience: { ...message.audience } };
  }

  async lastSeenAt(actor: Actor): Promise<string | null> {
    return this.seen.get(`${actor.orgId}:${actor.userId}`) ?? null;
  }

  async markRead(actor: Actor, at: string): Promise<void> {
    const key = `${actor.orgId}:${actor.userId}`;
    const previous = this.seen.get(key);
    if (previous === undefined || Date.parse(at) > Date.parse(previous)) {
      this.seen.set(key, at);
    }
  }
}
