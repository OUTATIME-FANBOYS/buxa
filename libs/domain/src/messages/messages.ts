/*
 * Camp messages: who may read which message, and what the home shows (phase 6, home dashboards). Pure rules, no I/O. The database
 * enforces the same audience match in row-level security (migration 0035); these functions make the rule testable on its own and
 * let the service filter a list it has already loaded.
 */

import type { Actor } from '../permissions';
import { isOrgAccess } from '../roles/roles';

/** A role audience: the people who hold that role in the camp. */
export const MESSAGE_ROLE_AUDIENCES = ['instructor', 'guardian'] as const;
export type MessageRoleAudience = (typeof MESSAGE_ROLE_AUDIENCES)[number];

/** Who a message is for: a role, or one class (by class id). */
export type MessageAudience = { kind: 'role'; value: MessageRoleAudience } | { kind: 'class'; value: string };

/** A stored message. The body is plain text. */
export interface CampMessage {
  id: string;
  orgId: string;
  title: string;
  body: string;
  audience: MessageAudience;
  createdAt: string;
  authorUserId: string | null;
}

/** What the home needs to know about the viewer beyond the Actor: whether they are a guardian of this camp. */
export type MessageViewer = Pick<Actor, 'role' | 'instructor'> & { guardian?: boolean };

/** The home shows at most this many messages. */
export const HOME_MESSAGE_LIMIT = 3;

/**
 * Whether a viewer may read a message. Staff, admins and owners read every message in the camp. Everyone else reads a message only
 * when its audience matches them: the guardian role, the instructor role, or a class they are assigned to (`classIds`).
 * A viewer with none of those reads nothing. Fails closed for an unknown role.
 */
export const canReadMessage = (
  viewer: MessageViewer,
  message: Pick<CampMessage, 'audience'>,
  classIds: readonly string[],
): boolean => {
  if (!isOrgAccess(viewer.role)) {
    return false;
  }
  if (viewer.role !== 'viewer') {
    return true;
  }
  switch (message.audience.kind) {
    case 'role':
      return message.audience.value === 'guardian' ? viewer.guardian === true : viewer.instructor === true;
    case 'class':
      return classIds.includes(message.audience.value);
  }
};

/** The messages a viewer may read, in the order given. Does not change the list it is given. */
export function messagesVisibleTo<M extends Pick<CampMessage, 'audience'>>(
  viewer: MessageViewer,
  messages: readonly M[],
  classIds: readonly string[],
): M[] {
  return messages.filter(message => canReadMessage(viewer, message, classIds));
}

/** Newest first, ties broken by id so the order is stable. Returns a new array. */
export const newestFirst = <M extends Pick<CampMessage, 'createdAt' | 'id'>>(messages: readonly M[]): M[] =>
  [...messages].sort((a, b) => {
    const byTime = Date.parse(b.createdAt) - Date.parse(a.createdAt);

    return byTime !== 0 ? byTime : a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
  });

/** The messages the home shows: the newest few of the ones the viewer may read. */
export const messagesForHome = <M extends Pick<CampMessage, 'createdAt' | 'id'>>(
  visible: readonly M[],
  limit: number = HOME_MESSAGE_LIMIT,
): M[] => newestFirst(visible).slice(0, Math.max(0, limit));

/**
 * Whether a message is new to the viewer: posted after they last opened the home. A viewer who has never opened it has no last-seen
 * time, so every message they can read is new to them.
 */
export const isUnreadMessage = (message: Pick<CampMessage, 'createdAt'>, lastSeenAt: string | null): boolean =>
  lastSeenAt === null || Date.parse(message.createdAt) > Date.parse(lastSeenAt);
