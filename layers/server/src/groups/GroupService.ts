import {
  ageFits,
  can,
  decideAssignment,
  describeAssignmentRefusal,
  type Actor,
  type AssignmentDecision,
  type AssignmentOptions,
  type AssignmentRefusal,
  type AssignRole,
} from '@buxa/domain';
import type { AssignInput, Assignment, Group, GroupInput, Room, RoomInput, UnassignInput } from '@buxa/contracts';
import { assertAllowed } from '../shared/auth/authorize';
import type { AssignRequest, GroupRepository, Unassigned } from './GroupRepository';
import {
  SessionUndatedError,
  isAssignmentConflict,
  isAssignmentRefused,
  isCapacityBelowPlaced,
  isGroupInUse,
  isGroupNotFound,
  isRoomInUse,
  isNameTaken,
  isNotAssigned,
  isPersonNotFound,
  isRoomNotFound,
  isSessionNotFound,
  isSessionUndated,
} from './errors';

/** A failure a screen can show: a stable reason, the copy to show, and (for a refusal) the refusal itself. */
interface GroupFailure {
  reason: string;
  message: string;
  refusal?: AssignmentRefusal;
}

export type GroupOutcome<T> = { ok: true; value: T } | { ok: false; failure: GroupFailure };

/** One person's place in a dry run: the role they would be placed as, and the decision the real placement would reach. */
export interface PlacementPreviewItem {
  personId: string;
  role: AssignRole;
  decision: AssignmentDecision;
}

/** What a dry run of a placement says: each person's decision in order, and whether this viewer may override a ratio refusal. */
export interface PlacementPreview {
  items: PlacementPreviewItem[];
  canOverride: boolean;
}

interface GroupServiceDeps {
  repo: GroupRepository;
}

/**
 * What a screen or an API route may ask of groups, rooms and assignments. Each method checks its permission first (a denial throws
 * a 403, so a viewer cannot place anyone) and returns an outcome for the expected cases. Reads need people:read; every change needs
 * classes:manage; a ratio override needs attendance:override (admins and owners).
 */
/** What a summary of placement needs: the session's groups and how many campers still have no place. */
export interface PlacementSummary {
  groups: Group[];
  unplaced: number;
  /** Unplaced campers whose age fits no group. All of them for a role that may not place, as the placement page shows it. */
  needOverride: number;
}

export interface GroupService {
  /** Counts only: no camper is loaded. Needs people:read. */
  placementSummary(actor: Actor, sessionId: string): Promise<GroupOutcome<PlacementSummary>>;
  listGroups(actor: Actor, sessionId: string): Promise<GroupOutcome<Group[]>>;
  listRooms(actor: Actor, sessionId: string): Promise<GroupOutcome<Room[]>>;
  listAssignments(actor: Actor, sessionId: string): Promise<GroupOutcome<Assignment[]>>;
  createGroup(actor: Actor, sessionId: string, input: GroupInput): Promise<GroupOutcome<Group>>;
  updateGroup(actor: Actor, groupId: string, input: GroupInput): Promise<GroupOutcome<Group>>;
  createRoom(actor: Actor, sessionId: string, input: RoomInput): Promise<GroupOutcome<Room>>;
  updateRoom(actor: Actor, roomId: string, input: RoomInput): Promise<GroupOutcome<Room>>;
  /** Deletes a group no assignment refers to. Refused with `group_in_use` otherwise, so an ended placement's history stays whole. */
  deleteGroup(actor: Actor, groupId: string): Promise<GroupOutcome<void>>;
  /** Deletes a room no assignment refers to. Refused with `room_in_use` otherwise. */
  deleteRoom(actor: Actor, roomId: string): Promise<GroupOutcome<void>>;
  /** Places a person, or moves them within the session. Every rule runs; a refusal comes back with its reason. */
  assign(actor: Actor, input: AssignInput): Promise<GroupOutcome<Assignment>>;
  /** Ends a person's active placement in the session. Refused with `not_assigned` when there is none. Needs classes:manage. */
  unassign(actor: Actor, input: UnassignInput): Promise<GroupOutcome<Unassigned>>;
  /**
   * The dry run of `assign` for several people into one group and room: the same rule and order, no lock, no write. Needs
   * classes:manage, as placing does. The role is passed in: the caller reads it from the person's record.
   */
  previewPlacements(actor: Actor, input: PlacementPreviewInput): Promise<GroupOutcome<PlacementPreview>>;
  /** The ids of the groups whose age range fits every camper in `camperIds` on the session's first day. Needs classes:manage. */
  groupsFittingAges(actor: Actor, sessionId: string, camperIds: readonly string[]): Promise<GroupOutcome<string[]>>;
  /** Each camper's own fitting groups, by camper id, with one read of the ages and groups however many campers there are. */
  groupsFittingEach(
    actor: Actor,
    sessionId: string,
    camperIds: readonly string[],
  ): Promise<GroupOutcome<Map<string, string[]>>>;
}

export interface PlacementPreviewInput {
  sessionId: string;
  groupId: string;
  roomId: string;
  placements: { personId: string; role: AssignRole }[];
}

export function createGroupService({ repo }: GroupServiceDeps): GroupService {
  /** The session's groups and whether a camper's age fits one, from one read of each. */
  async function ageFitting(actor: Actor, sessionId: string, camperIds: readonly string[]) {
    const { startsOn, dates } = await repo.placementDates(actor, sessionId, camperIds);
    if (startsOn === null) {
      throw new SessionUndatedError();
    }
    const groups = await repo.listGroups(actor.userId, actor.orgId, sessionId);
    const born = new Map(dates.map(d => [d.personId, d.dateOfBirth] as const));
    const fits = (group: (typeof groups)[number], camperId: string): boolean =>
      ageFits(group.ageRange, born.get(camperId) ?? null, startsOn);

    return { groups, fits };
  }

  return {
    async placementSummary(actor, sessionId) {
      assertAllowed(actor, 'people:read');

      return attempt(async () => {
        const groups = await repo.listGroups(actor.userId, actor.orgId, sessionId);
        const { startsOn, birthDates } = await repo.unplacedByBirthDate(actor, sessionId);
        const mayPlace = can(actor, 'classes:manage') && startsOn !== null;
        const fitsNone = (dateOfBirth: string | null): boolean =>
          !mayPlace || !groups.some(g => ageFits(g.ageRange, dateOfBirth, startsOn));

        return {
          groups,
          unplaced: birthDates.reduce((sum, b) => sum + b.campers, 0),
          needOverride: birthDates.reduce((sum, b) => sum + (fitsNone(b.dateOfBirth) ? b.campers : 0), 0),
        };
      });
    },

    async listGroups(actor, sessionId) {
      assertAllowed(actor, 'people:read');

      return attempt(() => repo.listGroups(actor.userId, actor.orgId, sessionId));
    },

    async listRooms(actor, sessionId) {
      assertAllowed(actor, 'people:read');

      return attempt(() => repo.listRooms(actor.userId, actor.orgId, sessionId));
    },

    async listAssignments(actor, sessionId) {
      assertAllowed(actor, 'people:read');

      return attempt(() => repo.listAssignments(actor.userId, actor.orgId, sessionId));
    },

    async createGroup(actor, sessionId, input) {
      assertAllowed(actor, 'classes:manage');

      return attempt(() => repo.createGroup(actor, sessionId, input));
    },

    async updateGroup(actor, groupId, input) {
      assertAllowed(actor, 'classes:manage');

      return attempt(() => repo.updateGroup(actor, groupId, input));
    },

    async createRoom(actor, sessionId, input) {
      assertAllowed(actor, 'classes:manage');

      return attempt(() => repo.createRoom(actor, sessionId, input));
    },

    async updateRoom(actor, roomId, input) {
      assertAllowed(actor, 'classes:manage');

      return attempt(() => repo.updateRoom(actor, roomId, input));
    },

    async deleteGroup(actor, groupId) {
      assertAllowed(actor, 'classes:manage');

      return attempt(() => repo.deleteGroup(actor, groupId));
    },

    async deleteRoom(actor, roomId) {
      assertAllowed(actor, 'classes:manage');

      return attempt(() => repo.deleteRoom(actor, roomId));
    },

    async assign(actor, input) {
      assertAllowed(actor, 'classes:manage');
      const request: AssignRequest = {
        sessionId: input.sessionId,
        personId: input.personId,
        role: input.role,
        groupId: input.groupId,
        roomId: input.roomId,
      };

      return attempt(() => repo.assign(actor, request, facts => decideAssignment(facts, optionsFor(actor, input))));
    },

    async unassign(actor, input) {
      assertAllowed(actor, 'classes:manage');

      return attempt(() => repo.unassign(actor, { sessionId: input.sessionId, personId: input.personId }));
    },

    async previewPlacements(actor, input) {
      assertAllowed(actor, 'classes:manage');
      const canOverride = can(actor, 'attendance:override');
      const requests: AssignRequest[] = input.placements.map(p => ({
        sessionId: input.sessionId,
        personId: p.personId,
        role: p.role,
        groupId: input.groupId,
        roomId: input.roomId,
      }));

      return attempt(async () => {
        // No override here: the preview says what happens without one. A ratio refusal then tells the screen to ask for a reason.
        const decisions = await repo.previewPlacements(actor, input.sessionId, requests, facts =>
          decideAssignment(facts, { override: null, actorCanOverride: canOverride }),
        );

        return {
          canOverride,
          items: input.placements.map((p, i) => ({ personId: p.personId, role: p.role, decision: decisions[i] })),
        };
      });
    },

    async groupsFittingAges(actor, sessionId, camperIds) {
      assertAllowed(actor, 'classes:manage');

      return attempt(async () => {
        const { groups, fits } = await ageFitting(actor, sessionId, camperIds);

        return groups.filter(g => camperIds.every(id => fits(g, id))).map(g => g.id);
      });
    },

    async groupsFittingEach(actor, sessionId, camperIds) {
      assertAllowed(actor, 'classes:manage');

      return attempt(async () => {
        const { groups, fits } = await ageFitting(actor, sessionId, camperIds);

        return new Map(camperIds.map(id => [id, groups.filter(g => fits(g, id)).map(g => g.id)] as const));
      });
    },
  };
}

/** The override the person asked for, and whether they may use one (admins and owners). */
function optionsFor(actor: Actor, input: AssignInput): AssignmentOptions {
  return { override: input.override ?? null, actorCanOverride: can(actor, 'attendance:override') };
}

/** Runs one repository call and turns the expected errors into outcomes. Anything else is unexpected and is rethrown. */
async function attempt<T>(work: () => Promise<T>): Promise<GroupOutcome<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    if (isAssignmentRefused(error)) {
      return {
        ok: false,
        failure: {
          reason: error.refusal.reason,
          message: describeAssignmentRefusal(error.refusal),
          refusal: error.refusal,
        },
      };
    }
    const failure = failureOf(error);
    if (failure) {
      return { ok: false, failure };
    }
    throw error;
  }
}

/** The copy for each expected error that is not a refusal. Null for anything unexpected. */
function failureOf(error: unknown): GroupFailure | null {
  if (isSessionNotFound(error)) {
    return { reason: 'session_not_found', message: 'That session no longer exists.' };
  }
  if (isSessionUndated(error)) {
    return {
      reason: 'session_undated',
      message: 'Give this session its first and last day before placing people in it.',
    };
  }
  if (isGroupNotFound(error)) {
    return { reason: 'group_not_found', message: 'That group no longer exists.' };
  }
  if (isRoomNotFound(error)) {
    return { reason: 'room_not_found', message: 'That room no longer exists.' };
  }
  if (isGroupInUse(error)) {
    return {
      reason: 'group_in_use',
      message:
        'This group has people placed in it, now or before. It cannot be deleted; delete it only when it was never used.',
    };
  }
  if (isRoomInUse(error)) {
    return {
      reason: 'room_in_use',
      message:
        'This room has people placed in it, now or before. It cannot be deleted; delete it only when it was never used.',
    };
  }
  if (isPersonNotFound(error)) {
    return { reason: 'person_not_found', message: 'That person does not exist in this camp.' };
  }
  if (isNameTaken(error)) {
    return { reason: 'name_taken', message: `That ${error.what} name is already used in this session.` };
  }
  if (isCapacityBelowPlaced(error)) {
    return {
      reason: 'capacity_below_placed',
      message: `The ${error.what} capacity is below the campers already placed in it.`,
    };
  }
  if (isNotAssigned(error)) {
    return {
      reason: 'not_assigned',
      message: 'This person is not placed in this session, so there is nothing to unassign.',
    };
  }
  if (isAssignmentConflict(error)) {
    return {
      reason: 'assignment_conflict',
      message: 'This person was just placed by another change. Refresh and try again.',
    };
  }

  return null;
}
