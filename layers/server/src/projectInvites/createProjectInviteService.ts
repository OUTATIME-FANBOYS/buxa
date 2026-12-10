import type { Actor } from '@buxa/domain';
import { canInviteToProject, projectInviteExpiresAt } from '@buxa/domain';
import { badRequest, conflict, forbidden, HttpError, notFound } from '../shared/http/errors';
import { generateInviteToken, hashInviteToken, looksLikeInviteToken } from '../invites/inviteToken';
import { INVITE_UNUSABLE_MESSAGE } from '../invites/createInviteService';
import type { InviteEmailSender } from '../invites/email/InviteEmailSender';
import {
  ProjectInviteRefusedError,
  type AcceptingSession,
  type ProjectInviteRecord,
  type ProjectInviteRepository,
} from './ProjectInviteRepository';

export type AddToProjectResult = { kind: 'added'; personId: string } | { kind: 'invited'; invite: ProjectInviteRecord };

export interface AddToProjectInput {
  email: string;
  /** Needed only when no one in the camp has this email: people.phone and people.date_of_birth are NOT NULL in the schema. */
  givenName?: string;
  familyName?: string;
  phone?: string;
  dateOfBirth?: string;
}

export interface ProjectInviteServiceDeps {
  invites: ProjectInviteRepository;
  sender: InviteEmailSender;
  /** Builds the link the invite email carries from the raw token. The token is never stored; only its hash is. */
  buildAcceptUrl: (token: string) => string;
  now?: () => Date;
}

export interface ProjectInviteService {
  addToProject(actor: Actor, boardId: string, input: AddToProjectInput): Promise<AddToProjectResult>;
  listInvites(actor: Actor, boardId: string): Promise<ProjectInviteRecord[]>;
  resendInvite(actor: Actor, boardId: string, inviteId: string): Promise<ProjectInviteRecord>;
  cancelInvite(actor: Actor, boardId: string, inviteId: string): Promise<void>;
  accept(session: AcceptingSession, token: string): Promise<{ orgId: string; boardId: string }>;
}

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NAME_MAX = 80;

/** A calendar date written YYYY-MM-DD that exists (no 31 February). */
function isIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));

  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** The email text. It names no child and carries no medical or contact details beyond the invitee's own address. */
function inviteEmailText(acceptUrl: string, expiresAt: Date): string {
  return [
    'You have been invited to a project in a Buxa camp.',
    '',
    `Open this link to sign in and see the project: ${acceptUrl}`,
    '',
    `The link works once and expires on ${expiresAt.toUTCString()}.`,
    'If you did not expect this email, you can ignore it.',
  ].join('\n');
}

/**
 * Project invites (issue #475). Only an admin, an owner or the project's creator may invite, and the database decides the same rule
 * (migration 0019). A known camp person with a login is added at once; anyone else gets a person record and an invite that expires in
 * 7 days and works once.
 */
export function createProjectInviteService({
  invites,
  sender,
  buildAcceptUrl,
  now = () => new Date(),
}: ProjectInviteServiceDeps): ProjectInviteService {
  /** The project must be visible to the actor, and the actor must be allowed to invite to it. Otherwise the project reads as not found or forbidden. */
  async function requireInviter(actor: Actor, boardId: string): Promise<void> {
    const board = await invites.creatorOf(actor, boardId);
    if (!board) {
      throw notFound('Project not found.');
    }
    if (!canInviteToProject(actor, board.creatorId === actor.userId)) {
      throw forbidden('Only an admin, an owner or the project creator can invite people to this project.');
    }
  }

  async function sendInvite(to: string, token: string, expiresAt: Date): Promise<void> {
    try {
      await sender.send({
        to,
        subject: 'You have been invited to a project in Buxa',
        text: inviteEmailText(buildAcceptUrl(token), expiresAt),
      });
    } catch {
      // The sender's message is not shown: it may name the provider. The invite row stays, so staff can send it again.
      throw new HttpError(
        502,
        'The invite was saved but the email could not be sent. Send it again from the project members list.',
      );
    }
  }

  return {
    async addToProject(actor, boardId, input) {
      await requireInviter(actor, boardId);
      const email = input.email.trim().toLowerCase();
      if (email.length > 254 || !EMAIL_SHAPE.test(email)) {
        throw badRequest('Enter a valid email address.');
      }

      const existing = await invites.findPersonByEmail(actor, email);
      if (existing?.userId) {
        const added = await invites.addMember(actor, boardId, existing.userId);
        if (!added) {
          throw conflict('This person is already on this project.');
        }

        return { kind: 'added', personId: existing.id };
      }

      let personId: string;
      if (existing) {
        // In the camp without a login yet: the invite links the login to this same person when it is accepted.
        personId = existing.id;
      } else {
        const givenName = input.givenName?.trim() ?? '';
        const familyName = input.familyName?.trim() ?? '';
        if (!givenName || !familyName || givenName.length > NAME_MAX || familyName.length > NAME_MAX) {
          throw badRequest('Enter the given and family name for this person.');
        }
        const phone = input.phone?.trim() ?? '';
        if (phone.length < 3 || phone.length > 32) {
          throw badRequest('Enter a phone number for this person.');
        }
        const dateOfBirth = input.dateOfBirth?.trim() ?? '';
        if (!isIsoDate(dateOfBirth)) {
          throw badRequest('Enter a valid date of birth (YYYY-MM-DD).');
        }
        const created = await invites.createPerson(actor, { email, givenName, familyName, phone, dateOfBirth });
        personId = created.id;
      }

      const token = generateInviteToken();
      const expiresAt = projectInviteExpiresAt(now());
      const invite = await invites.createInvite(actor, {
        boardId,
        personId,
        email,
        tokenHash: hashInviteToken(token),
        expiresAt,
      });
      await sendInvite(email, token, expiresAt);

      return { kind: 'invited', invite };
    },

    async listInvites(actor, boardId) {
      await requireInviter(actor, boardId);

      return invites.listInvites(actor, boardId);
    },

    async resendInvite(actor, boardId, inviteId) {
      await requireInviter(actor, boardId);
      const token = generateInviteToken();
      const expiresAt = projectInviteExpiresAt(now());
      const invite = await invites.resendInvite(actor, {
        boardId,
        inviteId,
        tokenHash: hashInviteToken(token),
        expiresAt,
      });
      if (!invite) {
        throw notFound('This invite cannot be sent again. It may already have been used or cancelled.');
      }
      await sendInvite(invite.email, token, expiresAt);

      return invite;
    },

    async cancelInvite(actor, boardId, inviteId) {
      await requireInviter(actor, boardId);
      const cancelled = await invites.cancelInvite(actor, { boardId, inviteId });
      if (!cancelled) {
        throw notFound('This invite cannot be cancelled. It may already have been used or cancelled.');
      }
    },

    async accept(session, token) {
      if (!looksLikeInviteToken(token)) {
        throw notFound(INVITE_UNUSABLE_MESSAGE);
      }
      try {
        return await invites.accept(session, hashInviteToken(token));
      } catch (error) {
        if (!(error instanceof ProjectInviteRefusedError)) {
          throw error;
        }
        switch (error.reason) {
          case 'wrong_email':
            throw forbidden('This invite is for another email address.');
          case 'wrong_camp':
            throw forbidden('This invite is for another camp.');
          case 'already_linked':
            throw conflict('You are already linked to another person in this camp.');
          default:
            throw notFound(INVITE_UNUSABLE_MESSAGE);
        }
      }
    },
  };
}
