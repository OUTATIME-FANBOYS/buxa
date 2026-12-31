import type { ArchivedCampRecord } from './OrgRepository';
import type {
  ChangeMemberRoleInput,
  CreatedOrg,
  HoldLengthInput,
  Members,
  NewOrgInput,
  Org,
  OrgPatchInput,
  OrgSummary,
  SetMemberExpiryInput,
  TimeZoneInput,
} from '@buxa/contracts';
import { can, isTimeZone, isValidHoldMinutes, type Actor } from '@buxa/domain';
import { assertAllowed } from '../shared/auth/authorize';
import { badRequest, conflict, notFound } from '../shared/http/errors';
import { isSlugTaken, type OrgRepository } from './OrgRepository';
import { guard } from '../shared/errors';

/**
 * What can be done with camps. Route handlers call it now and Server Actions will too, so the rules (who may do what, what a
 * duplicate address means) live here once. It never sees HTTP: callers parse input and work out the Actor.
 */
export interface OrgService {
  createCamp(ownerId: string, input: NewOrgInput): Promise<CreatedOrg>;
  getCamp(actor: Actor): Promise<Org>;
  renameCamp(actor: Actor, input: OrgPatchInput): Promise<OrgSummary>;
  /**
   * Needs org:update (owner and admin). Sets the camp's IANA zone, which changes how days and the 23:00 check-out are counted.
   * Stored times do not change. Refused unless the zone is one the runtime lists. Audited as camp.timezone_change.
   */
  setTimeZone(actor: Actor, input: TimeZoneInput): Promise<void>;
  /** Needs org:update (owner and admin). Sets how long a seat hold lasts; null is the default (15 minutes). Holds already placed keep their time. */
  setHoldLength(actor: Actor, input: HoldLengthInput): Promise<void>;
  listMembers(actor: Actor): Promise<Members>;
  /** Needs members:change_role. Sets one member's permission role; the rules (self, owner, last owner) are checked here and in the database. */
  changeMemberRole(actor: Actor, input: ChangeMemberRoleInput): Promise<void>;
  /**
   * Needs members:change_role, with the same owner rule as a role change: an admin cannot expire an owner. Sets the day the
   * member's access ends, or clears it. An expired member has no access to the camp.
   */
  setMemberExpiry(actor: Actor, input: SetMemberExpiryInput): Promise<void>;
  /**
   * Needs members:remove (owner and admin), only on someone below the actor (an owner may act on anyone), never oneself, and never
   * the last owner whose access does not end. Revokes their access; their person record and history stay.
   */
  removeMember(actor: Actor, userId: string): Promise<void>;
  /** Owner only. Hides the camp and keeps all its data. */
  archiveCamp(actor: Actor, orgId: string): Promise<{ archivedAt: string }>;
  /** Owner only. Makes an archived camp active again; its data is unchanged. Refuses a camp that is not archived. */
  unarchiveCamp(actor: Actor, orgId: string): Promise<void>;
  /** Owner only. Removes the camp and everything in it. `confirmName` must equal the camp's name exactly (capitals included). */
  deleteCamp(actor: Actor, orgId: string, confirmName: string): Promise<void>;
  /** The archived camps this person belongs to. Read-only; any role may see them. */
  listArchivedCamps(userId: string): Promise<ArchivedCampRecord[]>;
}

const LAST_OWNER = 'A camp must keep an owner whose access does not end.';

/** Ending or lowering an owner's access needs another owner whose access does not end. The database enforces the same. */
function keepLastingOwner(members: Members['members'], target: Members['members'][number]): void {
  const anotherStays = members.some(m => m.id !== target.id && m.role === 'owner' && m.expiresAt === null);
  if (target.role === 'owner' && !anotherStays) {
    throw conflict(LAST_OWNER);
  }
}

export function createOrgService(orgs: OrgRepository): OrgService {
  return {
    async createCamp(ownerId, input) {
      // Any signed-in person may start a camp; they become its owner.
      try {
        return await orgs.createWithOwner(input, ownerId);
      } catch (error) {
        throw isSlugTaken(error) ? conflict(error.message) : error;
      }
    },
    async getCamp(actor) {
      assertAllowed(actor, 'org:read');

      return guard(() => orgs.get(actor.userId, actor.orgId));
    },
    async renameCamp(actor, input) {
      assertAllowed(actor, 'org:update');

      return guard(() => orgs.rename(actor, input));
    },
    async setTimeZone(actor, input) {
      assertAllowed(actor, 'org:update');
      if (!isTimeZone(input.timezone)) {
        throw badRequest('Choose a valid time zone.');
      }

      await guard(() => orgs.setTimeZone(actor, input.timezone));
    },
    async setHoldLength(actor, input) {
      assertAllowed(actor, 'org:update');
      if (input.holdMinutes !== null && !isValidHoldMinutes(input.holdMinutes)) {
        throw badRequest('Enter between 5 and 60 minutes, or leave it empty for the default.');
      }

      await guard(() => orgs.setHoldMinutes(actor, input.holdMinutes));
    },
    async listMembers(actor) {
      assertAllowed(actor, 'members:read');
      const members = await orgs.listMembers(actor.userId, actor.orgId);
      // Staff email addresses are for admins and above. Everyone else gets names and roles.
      const seeEmail = can(actor, 'members:read_contact');

      return { members: members.map(m => ({ ...m, email: seeEmail ? m.email : null })) };
    },
    async changeMemberRole(actor, input) {
      const members = await guard(() => orgs.listMembers(actor.userId, actor.orgId));
      const target = members.find(m => m.id === input.userId);
      if (!target) {
        throw notFound('Person not found');
      }
      assertAllowed(actor, 'members:change_role', {
        orgId: actor.orgId,
        target: { userId: target.id, role: target.role },
        newRole: input.role,
      });
      if (input.role !== 'owner') {
        keepLastingOwner(members, target);
      }
      await guard(() => orgs.changeMemberRole(actor, input.userId, input.role));
    },
    async setMemberExpiry(actor, input) {
      const members = await guard(() => orgs.listMembers(actor.userId, actor.orgId));
      const target = members.find(m => m.id === input.userId);
      if (!target) {
        throw notFound('Person not found');
      }
      // The role rules: not oneself, and only someone above the target (an owner may act on anyone). newRole is the target's own role,
      // so this checks the actor's standing and nothing else.
      assertAllowed(actor, 'members:change_role', {
        orgId: actor.orgId,
        target: { userId: target.id, role: target.role },
        newRole: target.role,
      });
      // The day is the start of that day in UTC; a clear is no expiry.
      const expiresAt = input.intent === 'set' ? `${input.expiresOn}T00:00:00.000Z` : null;
      if (expiresAt !== null) {
        keepLastingOwner(members, target);
      }
      await guard(() => orgs.setMemberExpiry(actor, input.userId, expiresAt));
    },
    async removeMember(actor, userId) {
      const members = await guard(() => orgs.listMembers(actor.userId, actor.orgId));
      const target = members.find(m => m.id === userId);
      if (!target) {
        throw notFound('Person not found');
      }
      assertAllowed(actor, 'members:remove', { orgId: actor.orgId, target: { userId: target.id, role: target.role } });
      keepLastingOwner(members, target);
      await guard(() => orgs.removeMember(actor, userId));
    },
    async archiveCamp(actor, orgId) {
      assertAllowed(actor, 'org:archive', { orgId });

      return guard(() => orgs.archive(actor));
    },
    async unarchiveCamp(actor, orgId) {
      assertAllowed(actor, 'org:unarchive', { orgId });

      await guard(() => orgs.unarchive(actor));
    },
    async deleteCamp(actor, orgId, confirmName) {
      assertAllowed(actor, 'org:delete', { orgId });
      const camp = await guard(() => orgs.get(actor.userId, actor.orgId));
      if (confirmName !== camp.name) {
        throw badRequest(
          'To delete the camp, type its name exactly as it is written, capitals included. Nothing was deleted.',
        );
      }
      await guard(() => orgs.deleteCamp(actor, confirmName));
    },
    async listArchivedCamps(userId) {
      return guard(() => orgs.archivedCampsOf(userId));
    },
  };
}
