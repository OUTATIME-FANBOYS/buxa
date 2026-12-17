import { can, isUnreadMessage, messagesForHome, messagesVisibleTo, type Actor, type CampMessage } from '@buxa/domain';
import { PostCampMessageInputSchema } from '@buxa/contracts';
import type { MessageRepository } from './MessageRepository';

/*
 * Camp messages on the home (phase 6, home dashboards). An admin or owner posts a short plain-text message to a role or a class;
 * teachers and guardians see the ones that match them. The database (row-level security, migration 0035) is the gate; this service
 * checks the permission and the input first, then filters the loaded list with the same audience rule (messagesVisibleTo), so the
 * home never shows a message the database would refuse.
 */

export interface MessageDeps {
  repo: MessageRepository;
  now: () => Date;
}

/** The actor's role does not allow the action. Maps to a 403 at the edge. */
export class MessageForbiddenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MessageForbiddenError';
  }
}

/** The input is not a valid message. The message is the first problem, in words a person can act on. */
export class MessageInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MessageInputError';
  }
}

export interface HomeMessage extends CampMessage {
  /** True when the message was posted after the viewer last opened the home. */
  unread: boolean;
}

export interface HomeMessages {
  /** At most three, newest first. */
  messages: HomeMessage[];
  /** How many messages the viewer may read in all, for a "See all" link. */
  total: number;
}

/** Posts a message. Only an admin or owner may post (`messages:post`). Writes the audit row in the same transaction. */
export async function postMessage(deps: MessageDeps, actor: Actor, input: unknown): Promise<CampMessage> {
  if (!can(actor, 'messages:post')) {
    throw new MessageForbiddenError('Only an admin or owner can post a message');
  }
  const parsed = PostCampMessageInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new MessageInputError(parsed.error.issues[0]?.message ?? 'Check the message');
  }

  return deps.repo.insertMessage(actor, {
    title: parsed.data.title,
    body: parsed.data.body,
    audience: parsed.data.audience,
  });
}

/**
 * The messages the home shows for this actor: the newest few they may read, each with its unread flag. Reads only what the
 * database returns to this actor, then applies the audience rule again.
 */
export async function listMessagesFor(deps: MessageDeps, actor: Actor, limit = 3): Promise<HomeMessages> {
  const viewer = await deps.repo.viewerContext(actor);
  const all = await deps.repo.listMessages(actor);
  const visible = messagesVisibleTo(
    { role: actor.role, instructor: actor.instructor, guardian: viewer.guardian },
    all,
    viewer.classIds,
  );
  const lastSeen = await deps.repo.lastSeenAt(actor);

  return {
    messages: messagesForHome(visible, limit).map(message => ({
      ...message,
      unread: isUnreadMessage(message, lastSeen),
    })),
    total: visible.length,
  };
}

/** Records that the actor has seen the home's messages now. */
export async function markMessagesRead(deps: MessageDeps, actor: Actor): Promise<void> {
  await deps.repo.markRead(actor, deps.now().toISOString());
}
