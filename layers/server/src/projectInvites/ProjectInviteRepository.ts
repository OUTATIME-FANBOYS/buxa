import type { Actor } from '@buxa/domain';

/** A person in the camp, as the picker sees them. userId is null until the person has a login. */
export interface CampPerson {
  id: string;
  email: string;
  name: string;
  userId: string | null;
}

export interface ProjectInviteRecord {
  id: string;
  boardId: string;
  personId: string;
  email: string;
  name: string;
  createdAt: string;
  expiresAt: string;
  acceptedAt: string | null;
  cancelledAt: string | null;
}

/** The session that accepts an invite. orgId is the camp the session is in, or null when it is not in one yet. */
export interface AcceptingSession {
  userId: string;
  email: string;
  orgId: string | null;
}

export type ProjectInviteRefusalReason =
  'unusable' | 'wrong_email' | 'wrong_camp' | 'already_linked' | 'expired' | 'used' | 'cancelled';

/** Raised by an accept when the database refuses it. The reason is the app's name for the refusal, never a row detail. */
export class ProjectInviteRefusedError extends Error {
  constructor(readonly reason: ProjectInviteRefusalReason) {
    super(reason);
    this.name = 'ProjectInviteRefusedError';
  }
}

export interface ProjectInviteRepository {
  /** The creator of a project the actor can see, or null when the project is not visible to them (or does not exist). */
  creatorOf(actor: Actor, boardId: string): Promise<{ creatorId: string | null } | null>;
  findPersonByEmail(actor: Actor, email: string): Promise<CampPerson | null>;
  createPerson(
    actor: Actor,
    person: { email: string; givenName: string; familyName: string; phone: string; dateOfBirth: string },
  ): Promise<CampPerson>;
  /** Adds a person who already has a login to the project. False when they are already a member. */
  addMember(actor: Actor, boardId: string, userId: string): Promise<boolean>;
  createInvite(
    actor: Actor,
    input: { boardId: string; personId: string; email: string; tokenHash: Buffer; expiresAt: Date },
  ): Promise<ProjectInviteRecord>;
  /** Sends a pending or expired invite again with a new token and a new expiry. Null when it cannot be sent again. */
  resendInvite(
    actor: Actor,
    input: { boardId: string; inviteId: string; tokenHash: Buffer; expiresAt: Date },
  ): Promise<ProjectInviteRecord | null>;
  /** Cancels a pending invite. False when there was nothing pending to cancel. */
  cancelInvite(actor: Actor, input: { boardId: string; inviteId: string }): Promise<boolean>;
  listInvites(actor: Actor, boardId: string): Promise<ProjectInviteRecord[]>;
  /** Accepts the invite with this token. Throws ProjectInviteRefusedError when it cannot be used. */
  accept(session: AcceptingSession, tokenHash: Buffer): Promise<{ orgId: string; boardId: string }>;
}
