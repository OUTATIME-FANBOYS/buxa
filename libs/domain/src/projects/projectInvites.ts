/**
 * Project invites for people who are not yet members (issue #475; docs/phases/05-staff-board.md, decision 7). Pure: no database, no
 * framework. The database checks the same rules in migration 0019 (can_manage_project_invites, buxa_accept_project_invite).
 */

import type { Actor } from '../permissions';
import { isOrgAccess } from '../roles/roles';

/** An invite can be accepted for this many days after it is sent or sent again. */
export const PROJECT_INVITE_DAYS = 7;

export const PROJECT_INVITE_STATUSES = ['pending', 'accepted', 'cancelled', 'expired'] as const;
export type ProjectInviteStatus = (typeof PROJECT_INVITE_STATUSES)[number];

export interface ProjectInviteTimes {
  acceptedAt: Date | null;
  cancelledAt: Date | null;
  expiresAt: Date;
}

export const projectInviteExpiresAt = (from: Date): Date =>
  new Date(from.getTime() + PROJECT_INVITE_DAYS * 24 * 60 * 60 * 1000);

/**
 * The state of an invite at `now`. Accepted and cancelled win over expired: an invite that was used stays used. An invite is single
 * use, so a pending invite is the only one that can still be accepted.
 */
export function projectInviteStatus(invite: ProjectInviteTimes, now: Date): ProjectInviteStatus {
  if (invite.acceptedAt) {
    return 'accepted';
  }
  if (invite.cancelledAt) {
    return 'cancelled';
  }
  if (invite.expiresAt.getTime() <= now.getTime()) {
    return 'expired';
  }

  return 'pending';
}

/** Whether a pending invite can be sent again. Only a pending or expired invite can be resent; a used or cancelled one cannot. */
export function canResendProjectInvite(invite: ProjectInviteTimes, now: Date): boolean {
  const status = projectInviteStatus(invite, now);

  return status === 'pending' || status === 'expired';
}

/**
 * Who may invite someone to a project: an admin or an owner of the camp, or the project's creator. Other staff and viewers may not
 * invite, even to a project they belong to. The creator must still hold an org role (a login with no camp role cannot invite).
 */
export function canInviteToProject(actor: Pick<Actor, 'role' | 'instructor'>, isCreator: boolean): boolean {
  if (!isOrgAccess(actor.role)) {
    return false;
  }

  return actor.role === 'admin' || actor.role === 'owner' || isCreator;
}

export type ProjectInviteRefusal = 'wrong_email' | 'expired' | 'used' | 'cancelled';

export type ProjectInviteDecision = { allow: true } | { allow: false; reason: ProjectInviteRefusal };

/**
 * Whether a signed-in login may accept an invite. The email must match the invite's email (case-insensitive), and the invite must be
 * pending. Each refusal is a different reason so the app can say what happened, but the person sees one message for an invite that
 * cannot be used at all (see INVITE_UNUSABLE_MESSAGE in the server).
 */
export function canAcceptProjectInvite(
  invite: ProjectInviteTimes & { email: string },
  signedInEmail: string,
  now: Date,
): ProjectInviteDecision {
  if (invite.acceptedAt) {
    return { allow: false, reason: 'used' };
  }
  if (invite.cancelledAt) {
    return { allow: false, reason: 'cancelled' };
  }
  if (invite.expiresAt.getTime() <= now.getTime()) {
    return { allow: false, reason: 'expired' };
  }
  if (invite.email.trim().toLowerCase() !== signedInEmail.trim().toLowerCase()) {
    return { allow: false, reason: 'wrong_email' };
  }

  return { allow: true };
}
