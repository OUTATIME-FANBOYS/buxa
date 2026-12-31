import 'server-only';
import pg from 'pg';
import { poolConfigFor } from '@buxa/db';
import { createRemoteJWKSet } from 'jose';
import { decideStartup, readEmailConfirmation, type StartupDecision } from './auth/emailConfirmation';
import { createVerifier, type Verifier } from './auth/verifier';
import { loadConfig, type Config } from './config';
import { createLogger, errorName, type Logger } from './log';
import { after } from 'next/server';
import { createMemoryRateLimiter, createPgRateLimiter, type RateLimiter } from './rateLimit/limiter';
import type { Clock } from './clock';
import { createPgRepositories, type Repositories } from './repositories';
import { createAttendanceService } from '../attendance/createAttendanceService';
import { createClassService, type ClassService } from '../classes/ClassService';
import { createSeatHoldService, type SeatHoldService } from '../holds/SeatHoldService';
import { createCalendarService, type CalendarService } from '../calendar/CalendarService';
import { createPublicSessionService, type PublicSessionService } from '../publicSessions/PublicSessionService';
import { createCredentialService } from '../credentials/createCredentialService';
import { badgeCipher } from '../credentials/badgeCipher';
import { createImportService, type ImportService } from '../classes/import/ImportService';
import { createGroupService, type GroupService } from '../groups/GroupService';
import { createMembershipService } from '../memberships/createMembershipService';
import { createOrgService, type OrgService } from '../orgs/orgs';
import { createPeopleService } from '../people/createPeopleService';
import { createRegistrationService, type RegistrationService } from '../registration/RegistrationService';
import { systemClock } from './clock';
import { shareReads } from './readScope';
import { type AttendanceService } from '../attendance/AttendanceService';
import { type CredentialService } from '../credentials/CredentialService';
import { type MembershipService } from '../memberships/MembershipService';
import { type PeopleService } from '../people/PeopleService';
import { createInviteService } from '../invites/createInviteService';
import { type InviteService } from '../invites/InviteService';
import { createGateService } from '../gate/createGateService';
import type { GateService } from '../gate/GateService';
import { createKioskService } from '../gate/createKioskService';
import type { KioskService } from '../gate/KioskService';
import { createCodeSender, createMemoryCodeSender, type CodeSender } from '../gate/codeSender';
import { selectInviteEmailSender } from '../invites/email/InviteEmailSender';
import { createKanbanService, type KanbanService } from '../kanban/KanbanService';
import type { AccessLog } from './audit/accessLog';
import { createClamavScanner, type FileScanner } from '../registration/scanner';
import { createProjectSummaryService, type ProjectSummaryService } from '../projectSummary/ProjectSummaryService';
import { createCampAssistant, createGatewayModel, FakeAssistantModel, type CampAssistant } from '../assistant';

export interface Runtime {
  config: Config;
  log: Logger;
  pool: pg.Pool;
  repositories: Repositories;
  /** Undefined when Supabase is not configured; every authenticated route then answers 503. */
  verifier?: Verifier;
  services: Services;
  /** Shared request limits (see rateLimit/limiter.ts). Counted in Postgres, so every instance agrees. */
  rateLimiter: RateLimiter;
  /**
   * Resolves once the safety check has run. 'refuse' means the app must not serve: in production, Supabase must be shown to
   * require a confirmed address. A check that could not run is tried again on the next read.
   */
  startupCheck: Promise<StartupDecision>;
}

export interface Services {
  orgs: OrgService;
  people: PeopleService;
  memberships: MembershipService;
  credentials: CredentialService;
  attendance: AttendanceService;
  classes: ClassService;
  imports: ImportService;
  /** Groups, rooms and assignments for a session. Every placement runs the capacity, age, ratio and room rules. */
  groups: GroupService;
  registration: RegistrationService;
  /** Seat holds for registration. The form calls placeHold; the cleanup calls releaseExpiredHolds. */
  seatHolds: SeatHoldService;
  calendar: CalendarService;
  publicSessions: PublicSessionService;
  /** Teacher invites: an admin or owner invites a teacher by email, and the teacher joins with the link. */
  invites: InviteService;
  /** Check-in with a family's email: the gate, the desk and the camp's link (layers/server/src/gate). */
  gate: GateService;
  /** The tablet check-in kiosk: a link per session and 4-digit codes. */
  kiosk: KioskService;
  /** The staff board (tasks:* permissions). Every change is checked here before the repository stores it. */
  kanban: KanbanService;
  /** The camp assistant. Off until the owner turns it on for the camp (docs/specs/agents.md). No model until one is connected. */
  assistant: CampAssistant;
  /** The project summary agent: a stored weekly summary per project, read-only for tasks (docs/agents/AI-AGENTS.md). */
  projectSummary: ProjectSummaryService;
  /** Who viewed, downloaded or exported children's records (ids only). */
  accessLog: AccessLog;
}

export interface RuntimeOptions {
  env?: Record<string, string | undefined>;
  /** Replace storage (tests use an in-memory one). */
  repositories?: Repositories;
  /** Replace the identity provider. `null` means none, even if the environment names one. */
  verifier?: Verifier | null;
  logSink?: (line: string) => void;
  /** Replace the clock (tests control "now" and so the camp's local day). */
  clock?: Clock;
  /** Replace the request limiter (tests use the in-memory one). */
  rateLimiter?: RateLimiter;
  /** Replace where check-in codes are sent (tests keep them in memory). */
  codeSender?: CodeSender;
}

/** Everything the server side needs, built from the environment. */
export function createRuntime(options: RuntimeOptions = {}): Runtime {
  const config = loadConfig(options.env ?? process.env);
  const log = createLogger(config.logLevel, options.logSink);
  const pool = new pg.Pool(poolConfigFor(config.databaseUrl, { max: config.dbPoolMax, connectionTimeoutMillis: 5000 }));
  const repositories = shareReads(options.repositories ?? createPgRepositories(pool));
  const rateLimiter = options.rateLimiter ?? createPgRateLimiter(pool);
  const scanner = config.clamavAddress ? createClamavScanner(config.clamavAddress) : undefined;
  if (!scanner) {
    log.info('No malware scanner is configured (CLAMAV_ADDRESS): uploaded files are not scanned.');
  }
  const base = config.supabaseUrl?.replace(/\/+$/, '');

  const verifier: Verifier | undefined =
    options.verifier === null
      ? undefined
      : (options.verifier ??
        (base
          ? createVerifier({
              issuer: `${base}/auth/v1`,
              keys: createRemoteJWKSet(new URL(`${base}/auth/v1/.well-known/jwks.json`)),
            })
          : undefined));

  // One check at a time. A result that could not be read is forgotten, so the next request asks again.
  let checking: Promise<StartupDecision> | undefined;
  const checkStartup = async (): Promise<StartupDecision> => {
    if (!base || options.verifier !== undefined) {
      return 'ok';
    }
    const confirmation = config.supabasePublishableKey
      ? await readEmailConfirmation({ supabaseUrl: base, publishableKey: config.supabasePublishableKey })
      : 'unknown';
    const decision = decideStartup(confirmation, config.env);
    if (confirmation === 'unknown') {
      checking = undefined;
      log.warn(
        { confirmation },
        'could not verify that Supabase requires email confirmation; check Authentication > Providers > Email',
      );
    } else if (decision !== 'ok') {
      log[decision === 'refuse' ? 'fatal' : 'warn'](
        'Supabase is set to auto-confirm sign-ups or to allow anonymous sign-ins. Turn on "Confirm email" and turn off anonymous sign-ins (Authentication).',
      );
    }

    return decision;
  };
  const startupCheck = (): Promise<StartupDecision> => (checking ??= checkStartup());
  void startupCheck();

  return {
    config,
    log,
    pool,
    repositories,
    verifier,
    rateLimiter,
    services: createServices(
      repositories,
      options.clock ?? systemClock,
      {
        pepper: config.gatePepper ?? null,
        sender:
          options.codeSender ??
          createCodeSender({
            environment: config.env,
            log,
            transport: selectInviteEmailSender(options.env ?? process.env),
          }),
        limiter: rateLimiter,
        log,
      },
      {
        childData: config.assistantChildData,
        cursorKey: config.assistantCursorKey,
        fakeModel: config.assistantFakeModel,
        gatewayModel: config.assistantModel,
      },
      scanner,
    ),
    get startupCheck() {
      return startupCheck();
    },
  };
}

/** Services are built from repositories and a clock only, so tests can assemble them without a runtime. */
export function createServices(
  repositories: Repositories,
  clock: Clock,
  gateDeps: GateDeps = defaultGateDeps(),
  assistantOptions: { childData: boolean; cursorKey?: string; fakeModel?: boolean; gatewayModel?: string } = {
    childData: false,
  },
  scanner?: FileScanner,
): Services {
  const { orgs, people, memberships, credentials, attendance, classes } = repositories;
  const peopleService = createPeopleService({ people, memberships, credentials, attendance, classes, orgs, clock });

  const built = {
    orgs: createOrgService(orgs),
    people: peopleService,
    memberships: createMembershipService({ memberships, people, classes, orgs, clock }),
    credentials: createCredentialService({
      credentials,
      people,
      memberships,
      attendance,
      orgs,
      clock,
      cipher: badgeCipher,
    }),
    attendance: createAttendanceService({
      attendance,
      classes,
      groups: repositories.groups,
      people,
      memberships,
      orgs,
      clock,
    }),
    ...createClassServices(repositories, clock),
    registration: createRegistrationService(
      repositories.registration,
      badges =>
        createCredentialService({
          credentials: badges,
          people,
          memberships,
          attendance,
          orgs,
          clock,
          cipher: badgeCipher,
        }),
      peopleService,
      clock,
      scanner,
    ),
    calendar: createCalendarService({ repo: repositories.calendar }),
    publicSessions: createPublicSessionService({ repo: repositories.publicSessions }),
    invites: createInviteService({ invites: repositories.memberInvites }),
    gate: createGateService({
      gate: repositories.gate,
      pepper: gateDeps.pepper,
      cipher: badgeCipher,
      sender: gateDeps.sender,
      limiter: gateDeps.limiter,
      clock,
      // Sent after the reply (see createGateService). Outside a request, such as in a script, it just runs.
      defer: task => {
        const run = () =>
          task().catch(error => gateDeps.log?.error({ error: errorName(error) }, 'gate code request failed'));
        try {
          after(run);
        } catch {
          void run();
        }
      },
    }),
    kiosk: createKioskService({
      kiosk: repositories.kiosk,
      pepper: gateDeps.pepper,
      cipher: badgeCipher,
      limiter: gateDeps.limiter,
      clock,
    }),
    kanban: createKanbanService({ repo: repositories.kanban }),
    projectSummary: createProjectSummaryService({ repo: repositories.projectSummaries }),
    accessLog: repositories.accessLog,
  };

  return {
    ...built,
    assistant: createCampAssistant({
      classes: built.classes,
      kanban: built.kanban,
      groups: built.groups,
      people: built.people,
      attendance: built.attendance,
      // The gateway model when its key is set. Otherwise ASSISTANT_FAKE_MODEL=1 uses the stand-in outside production, or none.
      model: assistantOptions.gatewayModel
        ? createGatewayModel(assistantOptions.gatewayModel)
        : assistantOptions.fakeModel
          ? new FakeAssistantModel()
          : undefined,
      instructors: async actor =>
        (await built.people.list(actor, { role: 'instructor' })).map(p => ({
          id: p.id,
          name: `${p.givenName} ${p.familyName}`,
        })),
      timezoneOf: async scope => (await repositories.orgs.get(scope.userId, scope.orgId)).timezone,
      writes: false,
      drafts: repositories.assistant.drafts,
      chats: repositories.assistant.chats,
      killSwitch: repositories.assistant.killSwitch,
      knownNames: repositories.assistant.knownNames,
      atomically: repositories.assistant.atomically,
      audit: repositories.assistant.audit,
      childData: assistantOptions.childData,
      cursorKey: assistantOptions.cursorKey,
    }),
  };
}

/** What check-in with a family's email needs besides the repositories. The pepper is null when GATE_PEPPER is not set. */
interface GateDeps {
  pepper: string | null;
  sender: CodeSender;
  limiter: RateLimiter;
  /** Where a failed code request is logged; it fails after the reply, so no caller sees it. */
  log?: Logger;
}

/** For tests and tools that build services without a runtime: no pepper (the gate answers 503) and a sender that keeps messages. */
function defaultGateDeps(): GateDeps {
  return { pepper: null, sender: createMemoryCodeSender(), limiter: createMemoryRateLimiter() };
}

/** Classes, sessions, enrolments and the bulk import. Both storages come from `repositories` (Postgres in production). */
function createClassServices(
  repositories: Repositories,
  clock: Clock,
): Pick<Services, 'classes' | 'imports' | 'seatHolds' | 'groups'> {
  const timezoneOf = async (scope: { userId: string; orgId: string }): Promise<string> =>
    (await repositories.orgs.get(scope.userId, scope.orgId)).timezone;
  const holdMinutesOf = async (scope: { userId: string; orgId: string }): Promise<number | null> =>
    (await repositories.orgs.get(scope.userId, scope.orgId)).holdMinutes;
  const classes = repositories.classes;

  return {
    seatHolds: createSeatHoldService({ repo: repositories.seatHolds, classes, timezoneOf, holdMinutesOf }),
    groups: createGroupService({ repo: repositories.groups }),
    classes: createClassService({ repo: classes, timezoneOf, clock }),
    imports: createImportService({ classes, imports: repositories.imports, timezoneOf }),
  };
}

// One runtime per server process. Kept on globalThis so Next.js hot reloading in development does not open a new pool every edit.
const SLOT = Symbol.for('buxa.runtime');
type Holder = { [SLOT]?: Runtime };

export function getRuntime(): Runtime {
  const holder = globalThis as Holder;

  return (holder[SLOT] ??= createRuntime());
}

/** Tests install their own runtime (or clear it with undefined). */
export function installRuntime(runtime: Runtime | undefined): void {
  (globalThis as Holder)[SLOT] = runtime;
}
