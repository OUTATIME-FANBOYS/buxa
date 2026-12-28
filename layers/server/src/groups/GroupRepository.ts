import type { Actor, AssignmentDecision, AssignmentFacts, AssignRole, LocalDate } from '@buxa/domain';
import type { Assignment, Group, GroupInput, Room, RoomInput } from '@buxa/contracts';

export type { Assignment, Group, Room } from '@buxa/contracts';

/** Ends one person's active placement in a session. The group and room are read from that placement. */
export interface UnassignRequest {
  sessionId: string;
  personId: string;
}

/** The placement that was ended: the assignment's id and where it was. */
export interface Unassigned {
  id: string;
  personId: string;
  groupId: string;
  roomId: string;
}

/** What placing one person needs to name: the session, the person, the role, and the group and room to place them in. */
export interface AssignRequest {
  sessionId: string;
  personId: string;
  role: AssignRole;
  groupId: string;
  roomId: string;
}

/** The facts the assignment rule needs, gathered inside the transaction. */
export type GatheredAssignmentFacts = AssignmentFacts;

/**
 * The decision callback. The repository calls it inside the transaction, after locking the person, the group and the room, so the
 * facts it sees are the ones the write is based on. It must be pure: the service passes the domain rule, nothing else.
 */
export type AssignmentRule = (facts: GatheredAssignmentFacts) => AssignmentDecision;

/**
 * Storage for groups, rooms and assignments in one session. Callers decide whether something may happen (permissions); the
 * domain rules in @buxa/domain decide whether a placement is allowed. Implementations persist the change and write its audit entry
 * in the same transaction. Every method is scoped to the actor's organisation. Refusals and missing rows are thrown as the
 * errors in ./errors.ts after the transaction is rolled back, so nothing is written for a refused change.
 */
export interface GroupRepository {
  /** Throws SessionNotFoundError. */
  listGroups(userId: string, orgId: string, sessionId: string): Promise<Group[]>;
  /** Throws SessionNotFoundError. */
  listRooms(userId: string, orgId: string, sessionId: string): Promise<Room[]>;
  /** The active assignments of a session, with each person's name. Throws SessionNotFoundError. */
  listAssignments(userId: string, orgId: string, sessionId: string): Promise<Assignment[]>;
  /** Audits `group.create`. Throws SessionNotFoundError, NameTakenError. */
  createGroup(actor: Actor, sessionId: string, input: GroupInput): Promise<Group>;
  /** Audits `group.update` when a value changed. Throws GroupNotFoundError, NameTakenError, CapacityBelowPlacedError. */
  updateGroup(actor: Actor, groupId: string, input: GroupInput): Promise<Group>;
  /** Audits `room.create`. Throws SessionNotFoundError, NameTakenError. */
  createRoom(actor: Actor, sessionId: string, input: RoomInput): Promise<Room>;
  /** Audits `room.update` when a value changed. Throws RoomNotFoundError, NameTakenError, CapacityBelowPlacedError. */
  updateRoom(actor: Actor, roomId: string, input: RoomInput): Promise<Room>;
  /** Audits `group.delete`. Throws GroupNotFoundError, GroupInUseError when any assignment (active or ended) refers to it. */
  deleteGroup(actor: Actor, groupId: string): Promise<void>;
  /** Audits `room.delete`. Throws RoomNotFoundError, RoomInUseError when any assignment (active or ended) refers to it. */
  deleteRoom(actor: Actor, roomId: string): Promise<void>;
  /**
   * The only place that checks and places a person. In one transaction, under locks taken in a fixed order (person, group, room):
   * gathers the facts, runs `rule`, and on `allow` writes the placement (a new assignment, or a move of an existing one in this
   * session) and its audit entries (`assignment.create` or `assignment.move`, plus `assignment.override` when a ratio was overridden).
   * On `refuse` it throws AssignmentRefusedError and writes nothing. Throws PersonNotFoundError, GroupNotFoundError,
   * RoomNotFoundError, AssignmentConflictError.
   */
  assign(actor: Actor, request: AssignRequest, rule: AssignmentRule): Promise<Assignment>;
  /**
   * Ends the person's one active assignment in the session (sets it inactive; no row is deleted). Takes the same locks as assign, in
   * the same order: person, group, room. Audits `assignment.unassign` in the same transaction. Throws PersonNotFoundError,
   * NotAssignedError, AssignmentConflictError.
   */
  unassign(actor: Actor, request: UnassignRequest): Promise<Unassigned>;
  /**
   * The dry run of `assign`: the same facts, the same rule, and the same order (each allowed placement counts for the ones after
   * it, see PlacementPreview.ts). Reads only: it takes no locks and writes nothing. Returns one decision per request, in order.
   * Throws SessionNotFoundError, SessionUndatedError, PersonNotFoundError, GroupNotFoundError, RoomNotFoundError.
   */
  previewPlacements(
    actor: Actor,
    sessionId: string,
    requests: readonly AssignRequest[],
    rule: AssignmentRule,
  ): Promise<AssignmentDecision[]>;
  /**
   * The session's first day and the date of birth of each of these people who is in the camp, for the age check on the group list.
   * Read from the record itself, so it does not depend on what the viewer may see. Throws SessionNotFoundError.
   */
  placementDates(actor: Actor, sessionId: string, personIds: readonly string[]): Promise<PlacementDates>;
  /**
   * The campers (not archived) with no active camper placement in this session, counted by date of birth, so a caller can apply the
   * age rule without loading anyone. Throws SessionNotFoundError.
   */
  unplacedByBirthDate(actor: Actor, sessionId: string): Promise<UnplacedByBirthDate>;
}

export interface UnplacedByBirthDate {
  startsOn: LocalDate | null;
  birthDates: { dateOfBirth: LocalDate | null; campers: number }[];
}

/** The session's first camp day (null while it is undated) and each person's date of birth (null when unknown). */
export interface PlacementDates {
  startsOn: LocalDate | null;
  dates: { personId: string; dateOfBirth: LocalDate | null }[];
}
