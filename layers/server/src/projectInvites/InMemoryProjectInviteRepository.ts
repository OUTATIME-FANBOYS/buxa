import { randomUUID } from 'node:crypto';
import type { Actor } from '@buxa/domain';
import { canAcceptProjectInvite, canResendProjectInvite, projectInviteStatus } from '@buxa/domain';
import {
  ProjectInviteRefusedError,
  type AcceptingSession,
  type CampPerson,
  type ProjectInviteRecord,
  type ProjectInviteRepository,
} from './ProjectInviteRepository';

interface StoredBoard {
  id: string;
  orgId: string;
  creatorId: string | null;
}

interface StoredPerson extends CampPerson {
  orgId: string;
}

interface StoredInvite {
  id: string;
  orgId: string;
  boardId: string;
  personId: string;
  email: string;
  tokenHash: string;
  createdBy: string;
  createdAt: Date;
  expiresAt: Date;
  acceptedAt: Date | null;
  acceptedBy: string | null;
  cancelledAt: Date | null;
}

/**
 * Test double for the project invite repository. It applies the same rules as migration 0019: the invite's camp must match the
 * session's camp when the session has one, the signed-in email must match, the invite must be pending, and the person must be unlinked
 * or linked to this login. Nothing here touches a database. Methods return resolved or rejected promises, as the other test doubles do.
 */
export class InMemoryProjectInviteRepository implements ProjectInviteRepository {
  readonly boards = new Map<string, StoredBoard>();
  readonly people: StoredPerson[] = [];
  readonly members = new Set<string>();
  readonly campMembers = new Set<string>();
  readonly invites: StoredInvite[] = [];
  readonly audit: string[] = [];
  private readonly tokenHashes = new Map<string, string>();

  constructor(private readonly now: () => Date = () => new Date()) {}

  addBoard(orgId: string, creatorId: string | null): StoredBoard {
    const board = { id: randomUUID(), orgId, creatorId };
    this.boards.set(board.id, board);
    if (creatorId) {
      this.members.add(`${board.id}|${creatorId}`);
    }

    return board;
  }

  addPerson(orgId: string, email: string, name: string, userId: string | null = null): StoredPerson {
    const person = { id: randomUUID(), orgId, email, name, userId };
    this.people.push(person);

    return person;
  }

  creatorOf(actor: Actor, boardId: string): Promise<{ creatorId: string | null } | null> {
    const board = this.boards.get(boardId);
    if (!board || board.orgId !== actor.orgId) {
      return Promise.resolve(null);
    }

    return Promise.resolve({ creatorId: board.creatorId });
  }

  findPersonByEmail(actor: Actor, email: string): Promise<CampPerson | null> {
    const found = this.people.find(p => p.orgId === actor.orgId && p.email === email);

    return Promise.resolve(found ? { id: found.id, email: found.email, name: found.name, userId: found.userId } : null);
  }

  createPerson(
    actor: Actor,
    person: { email: string; givenName: string; familyName: string; phone: string; dateOfBirth: string },
  ): Promise<CampPerson> {
    const created = this.addPerson(actor.orgId, person.email, `${person.givenName} ${person.familyName}`);

    return Promise.resolve({ id: created.id, email: created.email, name: created.name, userId: null });
  }

  addMember(actor: Actor, boardId: string, userId: string): Promise<boolean> {
    const key = `${boardId}|${userId}`;
    if (this.members.has(key)) {
      return Promise.resolve(false);
    }
    this.members.add(key);
    this.audit.push('member.add');

    return Promise.resolve(true);
  }

  createInvite(
    actor: Actor,
    input: { boardId: string; personId: string; email: string; tokenHash: Buffer; expiresAt: Date },
  ): Promise<ProjectInviteRecord> {
    const hex = input.tokenHash.toString('hex');
    const invite: StoredInvite = {
      id: randomUUID(),
      orgId: actor.orgId,
      boardId: input.boardId,
      personId: input.personId,
      email: input.email,
      tokenHash: hex,
      createdBy: actor.userId,
      createdAt: this.now(),
      expiresAt: input.expiresAt,
      acceptedAt: null,
      acceptedBy: null,
      cancelledAt: null,
    };
    this.invites.push(invite);
    this.tokenHashes.set(hex, invite.id);
    this.audit.push('project.invite');

    return Promise.resolve(this.toRecord(invite));
  }

  resendInvite(
    actor: Actor,
    input: { boardId: string; inviteId: string; tokenHash: Buffer; expiresAt: Date },
  ): Promise<ProjectInviteRecord | null> {
    const invite = this.invites.find(
      i => i.id === input.inviteId && i.orgId === actor.orgId && i.boardId === input.boardId,
    );
    if (!invite || !canResendProjectInvite(invite, this.now())) {
      return Promise.resolve(null);
    }
    this.tokenHashes.delete(invite.tokenHash);
    invite.tokenHash = input.tokenHash.toString('hex');
    invite.expiresAt = input.expiresAt;
    this.tokenHashes.set(invite.tokenHash, invite.id);
    this.audit.push('project.invite_resend');

    return Promise.resolve(this.toRecord(invite));
  }

  cancelInvite(actor: Actor, input: { boardId: string; inviteId: string }): Promise<boolean> {
    const invite = this.invites.find(
      i => i.id === input.inviteId && i.orgId === actor.orgId && i.boardId === input.boardId,
    );
    if (!invite || projectInviteStatus(invite, this.now()) !== 'pending') {
      return Promise.resolve(false);
    }
    invite.cancelledAt = this.now();
    this.audit.push('project.invite_cancel');

    return Promise.resolve(true);
  }

  listInvites(actor: Actor, boardId: string): Promise<ProjectInviteRecord[]> {
    return Promise.resolve(
      this.invites.filter(i => i.orgId === actor.orgId && i.boardId === boardId).map(i => this.toRecord(i)),
    );
  }

  accept(session: AcceptingSession, tokenHash: Buffer): Promise<{ orgId: string; boardId: string }> {
    const id = this.tokenHashes.get(tokenHash.toString('hex'));
    const invite = this.invites.find(i => i.id === id);
    if (!invite) {
      return Promise.reject(new ProjectInviteRefusedError('unusable'));
    }
    if (session.orgId !== null && session.orgId !== invite.orgId) {
      return Promise.reject(new ProjectInviteRefusedError('wrong_camp'));
    }
    const decision = canAcceptProjectInvite(invite, session.email, this.now());
    if (!decision.allow) {
      return Promise.reject(
        new ProjectInviteRefusedError(decision.reason === 'wrong_email' ? 'wrong_email' : 'unusable'),
      );
    }

    const person = this.people.find(p => p.id === invite.personId);
    if (!person || (person.userId !== null && person.userId !== session.userId)) {
      return Promise.reject(new ProjectInviteRefusedError('unusable'));
    }
    if (this.people.some(p => p.orgId === invite.orgId && p.userId === session.userId && p.id !== person.id)) {
      return Promise.reject(new ProjectInviteRefusedError('already_linked'));
    }

    this.campMembers.add(`${invite.orgId}|${session.userId}`);
    person.userId = session.userId;
    this.members.add(`${invite.boardId}|${session.userId}`);
    invite.acceptedAt = this.now();
    invite.acceptedBy = session.userId;
    this.audit.push('project.invite_accept');

    return Promise.resolve({ orgId: invite.orgId, boardId: invite.boardId });
  }

  private toRecord(invite: StoredInvite): ProjectInviteRecord {
    const person = this.people.find(p => p.id === invite.personId);

    return {
      id: invite.id,
      boardId: invite.boardId,
      personId: invite.personId,
      email: invite.email,
      name: person?.name ?? '',
      createdAt: invite.createdAt.toISOString(),
      expiresAt: invite.expiresAt.toISOString(),
      acceptedAt: invite.acceptedAt?.toISOString() ?? null,
      cancelledAt: invite.cancelledAt?.toISOString() ?? null,
    };
  }
}
