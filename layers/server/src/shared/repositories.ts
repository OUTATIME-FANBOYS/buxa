import { withOneTransaction } from '@buxa/db';
import type { Pool } from 'pg';
import { PgAttendanceRepository } from '../attendance/PgAttendanceRepository';
import { type AttendanceRepository } from '../attendance/AttendanceRepository';
import type { CalendarRepository } from '../calendar/CalendarService';
import { PgCalendarRepository } from '../calendar/PgCalendarRepository';
import type { PublicSessionRepository } from '../publicSessions/PublicSessionService';
import { PgPublicSessionRepository } from '../publicSessions/PgPublicSessionRepository';
import type { ClassRepository } from '../classes/ClassRepository';
import { PgClassRepository } from '../classes/PgClassRepository';
import type { ImportRepository } from '../classes/import/ImportRepository';
import type { GroupRepository } from '../groups/GroupRepository';
import { PgGroupRepository } from '../groups/PgGroupRepository';
import { PgImportRepository } from '../classes/import/PgImportRepository';
import type { SeatHoldRepository } from '../holds/SeatHoldRepository';
import { PgSeatHoldRepository } from '../holds/PgSeatHoldRepository';
import { PgCredentialRepository, poolScope } from '../credentials/PgCredentialRepository';
import { type CredentialRepository } from '../credentials/CredentialRepository';
import { PgMembershipRepository } from '../memberships/PgMembershipRepository';
import { type MembershipRepository } from '../memberships/MembershipRepository';
import { PgOrgRepository } from '../orgs/PgOrgRepository';
import type { OrgRepository } from '../orgs/OrgRepository';
import { PgPeopleRepository } from '../people/PgPeopleRepository';
import { type PeopleRepository } from '../people/PeopleRepository';
import { PgRegistrationRepository } from '../registration/PgRegistrationRepository';
import type { RegistrationRepository } from '../registration/RegistrationRepository';
import { PgAccessLog, type AccessLog } from './audit/accessLog';
import { PgUserRepository } from '../users/PgUserRepository';
import type { MemberInviteRepository } from '../invites/MemberInviteRepository';
import { PgMemberInviteRepository } from '../invites/PgMemberInviteRepository';
import type { UserRepository } from '../users/UserRepository';
import type { GateRepository } from '../gate/GateRepository';
import { PgGateRepository } from '../gate/PgGateRepository';
import type { KioskRepository } from '../gate/KioskRepository';
import { PgKioskRepository } from '../gate/PgKioskRepository';
import type { KanbanRepository } from '../kanban/KanbanRepository';
import { PgKanbanRepository } from '../kanban/PgKanbanRepository';
import type { AssistantAudit, AssistantCaller, ChatStore, DraftStore, KillSwitchStore } from '../assistant/types';
import {
  PgAssistantAudit,
  PgDraftStore,
  PgKillSwitchStore,
  pgKnownNames,
  PgChatStore,
} from '../assistant/PgAssistantStore';
import type { ProjectSummaryRepository } from '../projectSummary/ProjectSummaryRepository';
import { PgProjectSummaryRepository } from '../projectSummary/PgProjectSummaryRepository';

/** Everything the services read and write. Swap an implementation here to change where data lives. */
export interface Repositories {
  users: UserRepository;
  orgs: OrgRepository;
  people: PeopleRepository;
  memberships: MembershipRepository;
  credentials: CredentialRepository;
  attendance: AttendanceRepository;
  /** Classes, sessions and enrolments. The Postgres adapter in production; the in-memory one is for tests. */
  classes: ClassRepository;
  /** The bulk import of classes' sessions. The Postgres adapter in production; the in-memory one is for tests. */
  imports: ImportRepository;
  /** Groups, rooms and assignments for a session (phase 4). The Postgres adapter in production; the in-memory one is for tests. */
  groups: GroupRepository;
  /** Registration forms and submissions. The Postgres adapter in production; the in-memory one is for tests. */
  registration: RegistrationRepository;
  /** Seat holds for registration. Postgres only: the seat rules live in the database. */
  seatHolds: SeatHoldRepository;
  /** The iCal feed token and the camp classes it reads. */
  calendar: CalendarRepository;
  /** The public session pages: read without sign-in. */
  publicSessions: PublicSessionRepository;
  /** Teacher invites: created, resent, listed, and accepted with the link. The Postgres adapter in production. */
  memberInvites: MemberInviteRepository;
  /** Check-in with a family's email: codes, device tokens and the camp's link. The Postgres adapter in production. */
  gate: GateRepository;
  /** The tablet check-in kiosk: session links, 4-digit codes and grants. Postgres only: the limits live in the database. */
  kiosk: KioskRepository;
  /** The staff board: boards, columns, tasks, comments, subtasks and activity. The Postgres adapter in production; in-memory for tests. */
  kanban: KanbanRepository;
  /** The camp assistant: its drafts, the camp's kill switch and its audit rows. Postgres in production; in-memory for tests. */
  assistant: {
    drafts: DraftStore;
    chats: ChatStore;
    killSwitch: KillSwitchStore;
    audit: AssistantAudit;
    knownNames: (caller: AssistantCaller) => Promise<string[]>;
    atomically: <T>(caller: AssistantCaller, work: () => Promise<T>) => Promise<T>;
  };
  /** Stored project summaries (the summary agent's output). Postgres only: visibility is the board's own. */
  projectSummaries: ProjectSummaryRepository;
  /** Views, downloads and exports of children's records. Append-only in Postgres; in-memory for tests. */
  accessLog: AccessLog;
}

export const createPgRepositories = (pool: Pool): Repositories => ({
  users: new PgUserRepository(pool),
  orgs: new PgOrgRepository(pool),
  people: new PgPeopleRepository(pool),
  memberships: new PgMembershipRepository(pool),
  credentials: new PgCredentialRepository(poolScope(pool)),
  attendance: new PgAttendanceRepository(pool),
  classes: new PgClassRepository(pool),
  imports: new PgImportRepository(pool),
  groups: new PgGroupRepository(pool),
  registration: new PgRegistrationRepository(pool),
  seatHolds: new PgSeatHoldRepository(pool),
  calendar: new PgCalendarRepository(pool),
  publicSessions: new PgPublicSessionRepository(pool),
  memberInvites: new PgMemberInviteRepository(pool),
  gate: new PgGateRepository(pool),
  kiosk: new PgKioskRepository(pool),
  kanban: new PgKanbanRepository(pool),
  assistant: {
    drafts: new PgDraftStore(pool),
    chats: new PgChatStore(pool),
    knownNames: pgKnownNames(pool),
    atomically: (caller, work) => withOneTransaction(pool, caller.userId, caller.orgId, work),
    killSwitch: new PgKillSwitchStore(pool),
    audit: new PgAssistantAudit(pool),
  },
  projectSummaries: new PgProjectSummaryRepository(pool),
  accessLog: new PgAccessLog(pool),
});
