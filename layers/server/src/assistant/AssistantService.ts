import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import { can, toLocalDate, type Actor } from '@buxa/domain';
import type { ClockFormat } from '@buxa/domain';
import type { ToolCall } from './model';
import type { ClassService } from '../classes/ClassService';
import type { KanbanService } from '../kanban/KanbanService';
import { forbidden, isHttpError } from '../shared/http/errors';
import { AssistantToolError, findTool, type ReadTool, type ToolContext, type ToolName, type WriteTool } from './tools';
import type { AssistantModel } from './model';
import { accessOf, areaGrants } from './access';
import { cleanSwitches, isOn, type Switches } from './switches';
import type { Run } from './run';
import { startScreen, type StartPage, type StartScreen } from './startScreen';
import { toolAllowed, type Wired } from './catalogue';
import { createChangeService, type ApplyOutcome, type ChangeView } from './changeService';
import type { GroupService } from '../groups/GroupService';
import type { PeopleService } from '../people/PeopleService';
import type { AttendanceService } from '../attendance/AttendanceService';
import type { ChangeTool } from './changeTools';
import { describePage, type PageContext } from './pageContext';
import { createChatService, type ChatService } from './chatService';
import { createNameMask } from './nameMask';
import { buildModelRequest, storable, fieldsDropped, type HistoryItem, type ToolResultInput } from './requestBuilder';
import { createPlanService, type PlanService, type PlanView } from './planService';
import type { Instructor } from './plan';
import { filtersOf, pageOf, signCursor, verifyCursor, type CursorBinding, type PageInfo } from './paging';
import {
  ASSISTANT_DISABLED_MESSAGE,
  ASSISTANT_DRAFT_TTL_MS,
  ASSISTANT_FORBIDDEN_MESSAGE,
  PLAN_TOOL,
  type AssistantActivity,
  type RoleSwitches,
  type AssistantAudit,
  type AssistantCaller,
  type ChatStore,
  type AssistantDecision,
  type DraftRecord,
  type DraftStatus,
  type DraftStore,
  type KillSwitchStore,
} from './types';

/** What the screen shows for a draft: what will change, the current values beside the new ones, and when it expires. */
export interface DraftView {
  id: string;
  tool: string;
  summary: string;
  current: unknown;
  next: unknown;
  args: Record<string, unknown>;
  expiresAt: string;
}

export type AssistantOutcome =
  | { kind: 'disabled'; message: string }
  | { kind: 'refused'; message: string }
  | { kind: 'unsupported'; message: string }
  | { kind: 'draft'; draft: DraftView }
  | { kind: 'plan'; plan: PlanView }
  // Several sessions asked for at once: one draft each, reviewed and created one at a time.
  | { kind: 'plans'; plans: PlanView[]; problems: string[] }
  | { kind: 'change'; change: ChangeView }
  | { kind: 'no_model'; message: string }
  | {
      kind: 'answer';
      text: string;
      results: Array<{ tool: string; data: unknown[]; note?: string; nextCursor?: string | null }>;
    };

export type ConfirmOutcome =
  | { kind: 'confirmed'; resultId: string | null }
  | { kind: 'changed'; resultId: string | null }
  | { kind: 'refused'; message: string }
  | { kind: 'expired' }
  | { kind: 'disabled'; message: string }
  | { kind: 'not_found' }
  | { kind: 'already_decided'; status: DraftStatus }
  | { kind: 'invalid'; message: string };

export const NO_MODEL_MESSAGE = 'No model provider connected.';

export interface AssistantSettings {
  enabled: boolean;
  switches: Switches;
  roles: RoleSwitches;
  connected: boolean;
  /** Only the owner may turn the whole assistant on or off. */
  isOwner: boolean;
  activity: AssistantActivity[];
}

export interface CampAssistant {
  /** Whether the camp has the assistant turned on. Anyone in the camp may read it. */
  status(actor: Actor): Promise<{ enabled: boolean }>;
  /** What the panel needs: may this person use it (camp and role switches), is a model connected, may they create. */
  capabilities(actor: Actor): Promise<{ enabled: boolean; connected: boolean; canCreate: boolean }>;
  /** Draft, confirm, discard and undo of a new session and its classes. */
  plans: PlanService;
  /** The empty chat: what needs attention and what to ask, from the tools this person may use. */
  start(actor: Actor, clockFormat?: ClockFormat, page?: StartPage): Promise<StartScreen | null>;
  /** Apply and discard for the other proposals. Screen buttons only. */
  changes: {
    apply(
      actor: Actor,
      draftId: string,
      keys: readonly string[],
      clockFormat?: ClockFormat,
      answer?: { key: string; choice: string },
    ): Promise<ApplyOutcome>;
    /** How an applied proposal is getting on. */
    progress(actor: Actor, draftId: string): Promise<Run | null>;
    stop(actor: Actor, draftId: string): Promise<boolean>;
    discard(actor: Actor, draftId: string): Promise<boolean>;
    undo(actor: Actor, draftId: string, clockFormat?: ClockFormat): Promise<ApplyOutcome>;
  };
  /** Saved chats, and asking with the open chat's memory. */
  chats: ChatService;
  /** The settings page. Needs org:update. */
  settings(actor: Actor): Promise<AssistantSettings>;
  setRoles(actor: Actor, roles: RoleSwitches): Promise<void>;
  setSwitches(actor: Actor, switches: Switches): Promise<void>;
  /** Reads the person's request. Reads run now; a change becomes a draft that waits for confirm. Nothing is written here. */
  ask(actor: Actor, request: string, options?: AskOptions): Promise<AssistantOutcome>;
  /**
   * Confirms a draft and runs the same service call the screen makes. `edit` replaces some of the draft's fields first; the decision
   * is then `changed`. A draft cannot be confirmed after it expires, or once it has a decision.
   */
  confirm(actor: Actor, draftId: string, edit?: Record<string, unknown>): Promise<ConfirmOutcome>;
  /** The kill switch. Owner only; anyone else is refused and the refusal is audited. */
  setEnabled(actor: Actor, enabled: boolean): Promise<void>;
}

export interface AskOptions {
  /** The person's own 12 or 24 hour choice, for the times in read results. */
  clockFormat?: ClockFormat;
  /** What the person is looking at. Ids from the browser, checked before use. */
  page?: PageContext;
  /** Earlier messages of the open chat. */
  history?: HistoryItem[];
}

export interface CampAssistantDeps {
  chats: ChatStore;
  classes: ClassService;
  kanban: KanbanService;
  groups?: GroupService;
  people?: PeopleService;
  attendance?: AttendanceService;
  /** Undefined while no provider is connected: the assistant then says so and calls nothing. */
  model?: AssistantModel;
  /** The camp's instructors, for drafting classes. */
  instructors?: (actor: Actor) => Promise<Instructor[]>;
  /** The camp's zone: the class times in a plan are wall-clock times there. */
  timezoneOf: (actor: AssistantCaller) => Promise<string>;
  /** Every camper and household member name in the camp, to withhold from the model. */
  knownNames: (caller: AssistantCaller) => Promise<string[]>;
  /** Runs the work as one database transaction. */
  atomically: <T>(caller: AssistantCaller, work: () => Promise<T>) => Promise<T>;
  /** Whether the model may draft the older one-change tools (task and class edits). Off in the app: the screen has no card for them. */
  writes?: boolean;
  drafts: DraftStore;
  killSwitch: KillSwitchStore;
  audit: AssistantAudit;
  /** ASSISTANT_CHILD_DATA. Off by default; the child-linked task text rule reads it. */
  childData?: boolean;
  /** ASSISTANT_CURSOR_KEY. Signs page cursors. Unset, no next-page cursor is issued and any cursor is refused. */
  cursorKey?: string;
  now?: () => Date;
  newId?: () => string;
}

/** Refusals are shown plainly, and the first Zod issue is the reason a value was turned down. */
function messageOf(error: unknown): string {
  if (error instanceof ZodError) {
    return error.issues[0]?.message ?? 'That value is not valid.';
  }
  if (error instanceof AssistantToolError) {
    return error.message;
  }

  return ASSISTANT_FORBIDDEN_MESSAGE;
}

/** True for the errors a tool call can meet and turn into a refusal (a permission 403, a missing record, invalid values). */
function isRefusal(error: unknown): boolean {
  return (
    (isHttpError(error) && error.statusCode === 403) || error instanceof AssistantToolError || error instanceof ZodError
  );
}

/** How many sessions one message may draft: each is a card the person has to read. */
const MAX_PLANS = 5;

/** A question, as opposed to a request to create or change something. */
const ASKS_ABOUT_CLASSES = /\bclass(es)?\b/i;
const READS_AS_QUESTION = /\?|^\s*(which|what|who|when|where|how|list|show|summari[sz]e)\b/i;
const ASKS_FOR_CHANGE = /\b(create|add|make|new|set ?up|schedule a|move|change|delete|remove|archive|assign|cancel)\b/i;

/**
 * A small model may answer a question about classes from the sessions alone. When the question names classes and the model asked
 * only for other reads, the classes are read too. With no call at all they are read only for a question: a message that merely
 * mentions classes ("no classes yet") keeps the model's own reply.
 */
function withClassRead(text: string, calls: ToolCall[]): ToolCall[] {
  const onlyReads = calls.every(call => findTool(call.tool)?.kind === 'read');
  const has = calls.some(call => call.tool === 'classes.list');
  if (
    (calls.length === 0 && !READS_AS_QUESTION.test(text)) ||
    !onlyReads ||
    has ||
    !ASKS_ABOUT_CLASSES.test(text) ||
    ASKS_FOR_CHANGE.test(text)
  ) {
    return calls;
  }

  return [...calls, { tool: 'classes.list', args: {} }];
}

export function createCampAssistant(deps: CampAssistantDeps): CampAssistant {
  const now = deps.now ?? (() => new Date());
  const newId = deps.newId ?? randomUUID;

  function idOf(row: unknown): string | null {
    const id = typeof row === 'object' && row !== null ? (row as { id?: unknown }).id : undefined;

    return typeof id === 'string' ? id : null;
  }

  const caller = (actor: Actor): AssistantCaller => ({ userId: actor.userId, orgId: actor.orgId });

  /** One audit row per confirmed, changed or refused action. The person is the actor; the assistant is named in the data. */
  async function audit(
    actor: Actor,
    decision: AssistantDecision,
    entry: {
      request: string;
      tool: string | null;
      entityId: string;
      draft?: DraftRecord | null;
      reason?: string | null;
      result?: string | null;
      enabled?: boolean;
    },
  ): Promise<void> {
    const action =
      entry.enabled !== undefined
        ? 'assistant.kill_switch'
        : decision === 'changed'
          ? 'assistant.change'
          : decision === 'confirmed'
            ? 'assistant.confirm'
            : 'assistant.refuse';
    await deps.audit.record({
      actor: caller(actor),
      action,
      entityId: entry.entityId,
      data: {
        via: 'camp_assistant',
        request: entry.request,
        tool: entry.tool,
        draft: entry.draft ? { args: entry.draft.args, current: entry.draft.current, next: entry.draft.next } : null,
        decision,
        reason: entry.reason ?? null,
        result: entry.result ?? null,
        ...(entry.enabled !== undefined ? { enabled: entry.enabled } : {}),
      },
    });
  }

  /**
   * One audit row per read tool call: the record ids returned, the counts, and the names of fields the allowlist dropped. No values,
   * no request text, so the log says who looked at what without repeating it.
   */
  async function auditRead(
    actor: Actor,
    tool: ToolName,
    total: number,
    kept: unknown[],
    page: PageInfo,
  ): Promise<void> {
    await deps.audit.record({
      actor: caller(actor),
      action: 'assistant.read',
      entityId: tool,
      data: {
        via: 'camp_assistant',
        tool,
        recordIds: kept.map(row => idOf(row)).filter((id): id is string => id !== null),
        returned: kept.length,
        total,
        truncated: page.more,
        cursorAfter: page.after,
        fieldsDropped: [...new Set(kept.flatMap(row => fieldsDropped(tool, row)))].sort(),
      },
    });
  }

  /** A refusal of a request that never became a draft: audited, then shown. */
  async function refuseRequest(actor: Actor, request: string, tool: string | null, reason: string, message: string) {
    await audit(actor, 'refused', { request, tool, entityId: tool ?? 'request', reason });

    return message;
  }

  const instructors = deps.instructors ?? (() => Promise.resolve([]));
  const writesOffered = deps.writes ?? true;

  /** The camp switch, then the switch for this person's role. */
  async function enabledFor(actor: Actor): Promise<boolean> {
    if (!(await deps.killSwitch.isEnabled(caller(actor)))) {
      return false;
    }
    const roles = await deps.killSwitch.roles(caller(actor));

    return actor.role === 'owner' || actor.role === 'admin' ? roles.admins : roles.teachers;
  }

  const plans = createPlanService({
    classes: deps.classes,
    drafts: deps.drafts,
    audit: deps.audit,
    instructors,
    timezoneOf: deps.timezoneOf,
    atomically: deps.atomically,
    // A new session is a "create" in the sessions area.
    enabledFor: async actor => (await enabledFor(actor)) && isOn(await switchesOf(actor), 'sessions', 'create'),
    now,
    newId,
  });
  const switchesOf = (actor: Actor) => deps.killSwitch.switches(caller(actor));
  const mayPlan = async (actor: Actor) => plans.permitted(actor) && isOn(await switchesOf(actor), 'sessions', 'create');

  const toolContext = (actor: Actor, clockFormat: ClockFormat): ToolContext => ({
    campClock: async () => ({
      timeZone: await deps.timezoneOf(caller(actor)),
      clockFormat,
    }),
    instructors,
    actor,
    classes: deps.classes,
    kanban: deps.kanban,
    childData: deps.childData ?? false,
    groups: deps.groups,
    people: deps.people,
    attendance: deps.attendance,
    now,
  });

  const wired: Wired = {
    groups: deps.groups !== undefined,
    people: deps.people !== undefined,
    attendance: deps.attendance !== undefined,
  };
  const changes = createChangeService({
    drafts: deps.drafts,
    killSwitch: deps.killSwitch,
    audit: deps.audit,
    enabled: enabledFor,
    wired,
    now,
    newId,
  });

  function toView(draft: DraftRecord): DraftView {
    return {
      id: draft.id,
      tool: draft.tool,
      summary: draft.summary,
      current: draft.current,
      next: draft.next,
      args: draft.args,
      expiresAt: draft.expiresAt.toISOString(),
    };
  }

  function requireSettings(actor: Actor): void {
    if (!can(actor, 'org:update')) {
      throw forbidden('Only a camp admin can open the assistant settings.');
    }
  }

  const service: CampAssistant = {
    plans,
    async start(actor, clockFormat = '24h', page) {
      return (await enabledFor(actor))
        ? startScreen(toolContext(actor, clockFormat), wired, await switchesOf(actor), await mayPlan(actor), page)
        : null;
    },
    changes: {
      apply: (actor, draftId, keys, clockFormat = '24h', answer) =>
        changes.apply(toolContext(actor, clockFormat), draftId, keys, answer),
      progress: (actor, draftId) => changes.progress(toolContext(actor, '24h'), draftId),
      stop: (actor, draftId) => changes.stop(actor, draftId),
      discard: (actor, draftId) => changes.discard(actor, draftId),
      undo: (actor, draftId, clockFormat = '24h') => changes.undo(toolContext(actor, clockFormat), draftId),
    },
    chats: createChatService({
      chats: deps.chats,
      drafts: deps.drafts,
      ask: (actor, request, options) => service.ask(actor, request, options),
      plans,
      changes: {
        state: (actor, draftId) => changes.state(toolContext(actor, '24h'), draftId),
        supersede: (actor, draftId) => changes.supersede(actor, draftId),
      },
      access: async actor => ({
        enabled: await enabledFor(actor),
        grants: await accessOf(actor, {
          classes: deps.classes,
          kanban: deps.kanban,
          childData: deps.childData ?? false,
        }),
        areas: areaGrants(await switchesOf(actor)),
      }),
      now,
      newId,
    }),

    async status(actor) {
      return { enabled: await deps.killSwitch.isEnabled(caller(actor)) };
    },

    async capabilities(actor) {
      return {
        enabled: await enabledFor(actor),
        connected: deps.model !== undefined,
        canCreate: await mayPlan(actor),
      };
    },

    async settings(actor) {
      requireSettings(actor);
      const [enabled, roles, activity, switches] = await Promise.all([
        deps.killSwitch.isEnabled(caller(actor)),
        deps.killSwitch.roles(caller(actor)),
        deps.audit.activity(caller(actor)),
        switchesOf(actor),
      ]);

      return {
        enabled,
        roles,
        activity,
        switches,
        connected: deps.model !== undefined,
        isOwner: actor.role === 'owner',
      };
    },

    async setRoles(actor, roles) {
      requireSettings(actor);
      await deps.killSwitch.setRoles(caller(actor), roles);
      await deps.audit.record({
        actor: caller(actor),
        action: 'assistant.settings',
        entityId: actor.orgId,
        data: {
          via: 'camp_assistant',
          request: `admins ${roles.admins ? 'on' : 'off'}, teachers ${roles.teachers ? 'on' : 'off'}`,
          tool: null,
          draft: null,
          decision: 'confirmed',
          reason: null,
          result: null,
        },
      });
    },

    async setSwitches(actor, given) {
      requireSettings(actor);
      const next = cleanSwitches({ ...(await switchesOf(actor)), ...given });
      await deps.killSwitch.setSwitches(caller(actor), next);
      await deps.audit.record({
        actor: caller(actor),
        action: 'assistant.settings',
        entityId: actor.orgId,
        data: {
          via: 'camp_assistant',
          request: Object.entries(cleanSwitches(given))
            .map(([key, on]) => `${key} ${on ? 'on' : 'off'}`)
            .join(', '),
          tool: null,
          draft: null,
          decision: 'confirmed',
          reason: null,
          result: null,
        },
      });
    },

    async ask(actor, request, { clockFormat = '24h', history = [], page: viewing }: AskOptions = {}) {
      const text = request.trim();
      if (text.length === 0) {
        return { kind: 'unsupported', message: 'Type what you would like the assistant to do.' };
      }
      if (!(await enabledFor(actor))) {
        const request = storable(createNameMask(await deps.knownNames(caller(actor))), text);
        await audit(actor, 'refused', { request, tool: null, entityId: 'request', reason: 'assistant_disabled' });

        return { kind: 'disabled', message: ASSISTANT_DISABLED_MESSAGE };
      }
      if (!deps.model) {
        return { kind: 'no_model', message: NO_MODEL_MESSAGE };
      }

      const switches = await switchesOf(actor);
      const offered = { writes: writesOffered, propose: await mayPlan(actor), actor, wired, switches };
      // Read before anything is sent: if the names cannot be read, nothing goes to the model.
      const names = createNameMask(await deps.knownNames(caller(actor)));
      // The only form of the request that audit rows and drafts keep.
      const kept = storable(names, text);
      const timeZone = await deps.timezoneOf(caller(actor));
      const today = toLocalDate(now(), timeZone);
      // What is on screen is not described for an area that may not be read.
      const seen = viewing && {
        ...viewing,
        ...(isOn(switches, 'sessions', 'read') ? {} : { sessionId: undefined }),
        ...(isOn(switches, 'projects', 'read') ? {} : { boardId: undefined }),
      };
      const page = await describePage(actor, seen, { classes: deps.classes, kanban: deps.kanban });
      const first = await deps.model.respond(
        buildModelRequest({ request: text, offered, names, today, history, page }),
      );
      // The real names go back in here, on the server, before any tool sees the arguments.
      const turn = names.restore(first);
      const proposals = turn.calls.filter(call => call.tool === PLAN_TOOL);
      if (proposals.length > 0 && !offered.propose) {
        return {
          kind: 'refused',
          message: await refuseRequest(actor, kept, PLAN_TOOL, 'forbidden', ASSISTANT_FORBIDDEN_MESSAGE),
        };
      }
      if (proposals.length > MAX_PLANS) {
        const message = `Ask for up to ${MAX_PLANS} sessions at a time.`;

        return {
          kind: 'refused',
          message: await refuseRequest(actor, kept, PLAN_TOOL, 'multiple_changes', message),
        };
      }
      if (proposals.length > 0) {
        const drafted: PlanView[] = [];
        const problems: string[] = [];
        // One after another: each draft is its own row, review and audit entry.
        for (const proposal of proposals) {
          const outcome = await plans.propose(actor, proposal.args, kept);
          if (outcome.kind === 'plan') {
            drafted.push(outcome.plan);
          } else {
            problems.push(outcome.message);
            await audit(actor, 'refused', { request: kept, tool: PLAN_TOOL, entityId: PLAN_TOOL, reason: 'refused' });
          }
        }
        const [first] = drafted;
        if (!first) {
          return { kind: 'refused', message: problems[0] ?? 'That plan is not valid.' };
        }

        return drafted.length === 1 && problems.length === 0
          ? { kind: 'plan', plan: first }
          : { kind: 'plans', plans: drafted, problems };
      }
      const calls = withClassRead(text, turn.calls).map(call => ({ call, tool: findTool(call.tool) }));
      // A tool the person lacks was not offered; a call to one anyway is refused here, before anything runs.
      const barred = calls.find(
        entry => entry.tool && !toolAllowed(entry.tool.name, actor, wired, switches, entry.call.args),
      );
      if (barred) {
        return {
          kind: 'refused',
          message: await refuseRequest(actor, kept, barred.call.tool, 'forbidden', ASSISTANT_FORBIDDEN_MESSAGE),
        };
      }
      const proposed = calls.find(entry => entry.tool && 'change' in entry.tool);
      if (proposed) {
        const tool = proposed.tool as ChangeTool;
        const parsed = tool.args.safeParse(proposed.call.args);
        if (!parsed.success) {
          return {
            kind: 'refused',
            message: await refuseRequest(actor, kept, tool.name, 'invalid_args', messageOf(parsed.error)),
          };
        }
        try {
          const change = await changes.propose(toolContext(actor, clockFormat), tool, parsed.data, kept);

          return { kind: 'change', change };
        } catch (error) {
          if (!isRefusal(error)) {
            throw error;
          }
          const message = isHttpError(error) ? ASSISTANT_FORBIDDEN_MESSAGE : messageOf(error);

          return { kind: 'refused', message: await refuseRequest(actor, kept, tool.name, 'invalid_args', message) };
        }
      }
      const unknown = calls.find(entry => !entry.tool || (entry.tool.kind === 'write' && !writesOffered));
      if (unknown) {
        return {
          kind: 'refused',
          message: await refuseRequest(actor, kept, unknown.call.tool, 'unknown_tool', 'The assistant cannot do that.'),
        };
      }
      const writes = calls.filter(entry => entry.tool?.kind === 'write');
      if (writes.length > 1) {
        return {
          kind: 'refused',
          message: await refuseRequest(actor, kept, null, 'multiple_changes', 'Ask for one change at a time.'),
        };
      }

      const ctx = toolContext(actor, clockFormat);
      const results: ToolResultInput[] = [];
      for (const entry of calls.filter(item => item.tool?.kind === 'read')) {
        const tool = entry.tool as ReadTool;
        const { cursor, ...toolArgs } = entry.call.args;
        // A cursor is bound to this person, this camp, this tool and these filters; any other use is refused.
        const binding: CursorBinding = {
          userId: actor.userId,
          orgId: actor.orgId,
          tool: tool.name,
          filters: filtersOf(toolArgs),
        };
        const cursorPage = verifyCursor(deps.cursorKey, cursor, binding);
        if (!cursorPage.ok) {
          return {
            kind: 'refused',
            message: await refuseRequest(actor, kept, tool.name, 'invalid_cursor', 'That page link is not valid.'),
          };
        }
        const parsed = tool.args.safeParse(toolArgs);
        if (!parsed.success) {
          return {
            kind: 'refused',
            message: await refuseRequest(actor, kept, tool.name, 'invalid_args', messageOf(parsed.error)),
          };
        }
        const key = deps.cursorKey;
        const issue = key ? (lastId: string) => signCursor(key, binding, lastId) : null;
        try {
          const rows = await tool.run(ctx, parsed.data);
          const paged = pageOf(rows as Array<{ id?: unknown }>, cursorPage.after, issue, tool.pageSize);
          await auditRead(actor, tool.name, rows.length, paged.rows, paged.page);
          results.push({ tool: tool.name, raw: paged.rows, page: paged.page });
        } catch (error) {
          if (!isRefusal(error)) {
            throw error;
          }
          const message = isHttpError(error) ? ASSISTANT_FORBIDDEN_MESSAGE : messageOf(error);
          const reason = isHttpError(error) ? 'forbidden' : 'tool_error';

          return { kind: 'refused', message: await refuseRequest(actor, kept, tool.name, reason, message) };
        }
      }

      const write = writes[0];
      if (write) {
        const tool = write.tool as WriteTool;
        const parsed = tool.args.safeParse(write.call.args);
        if (!parsed.success) {
          return {
            kind: 'refused',
            message: await refuseRequest(actor, kept, tool.name, 'invalid_args', messageOf(parsed.error)),
          };
        }
        if (!tool.permitted(actor)) {
          return {
            kind: 'refused',
            message: await refuseRequest(actor, kept, tool.name, 'forbidden', ASSISTANT_FORBIDDEN_MESSAGE),
          };
        }
        let prepared;
        try {
          prepared = await tool.prepare(ctx, parsed.data);
        } catch (error) {
          if (!isRefusal(error)) {
            throw error;
          }
          const message = isHttpError(error) ? ASSISTANT_FORBIDDEN_MESSAGE : messageOf(error);
          const reason = isHttpError(error) ? 'forbidden' : 'invalid_args';

          return { kind: 'refused', message: await refuseRequest(actor, kept, tool.name, reason, message) };
        }
        const at = now();
        const draft: DraftRecord = {
          id: newId(),
          orgId: actor.orgId,
          userId: actor.userId,
          requestText: kept,
          tool: tool.name,
          args: prepared.args,
          summary: prepared.summary,
          current: prepared.current,
          next: prepared.next,
          status: 'pending',
          createdAt: at,
          expiresAt: new Date(at.getTime() + ASSISTANT_DRAFT_TTL_MS),
          decidedAt: null,
          decisionArgs: null,
          resultId: null,
        };
        await deps.drafts.insert(draft);

        return { kind: 'draft', draft: toView(draft) };
      }

      let reply = turn.text;
      const shown = results.length > 0 ? buildModelRequest({ request: text, results }).results : [];
      if (results.length > 0) {
        const second = await deps.model.respond(
          buildModelRequest({ request: text, results, offered, names, today, history, page }),
        );
        // A model can come back with nothing once it has the results; what it said before them is better than that.
        reply = names.restore(second.text).trim() ? names.restore(second.text) : turn.text;
      }

      return { kind: 'answer', text: reply, results: shown };
    },

    async confirm(actor, draftId, edit) {
      const draft = await deps.drafts.find(caller(actor), draftId);
      if (!draft) {
        return { kind: 'not_found' };
      }
      // A session plan is confirmed only through plans.confirm.
      if (draft.tool === PLAN_TOOL) {
        return { kind: 'not_found' };
      }
      if (draft.status !== 'pending') {
        return { kind: 'already_decided', status: draft.status };
      }
      const tool = findTool(draft.tool) as WriteTool;

      if (!(await deps.killSwitch.isEnabled(caller(actor)))) {
        await deps.drafts.transition(caller(actor), draftId, 'pending', { status: 'refused', at: now() });
        await audit(actor, 'refused', {
          request: draft.requestText,
          tool: draft.tool,
          entityId: draftId,
          draft,
          reason: 'assistant_disabled',
        });

        return { kind: 'disabled', message: ASSISTANT_DISABLED_MESSAGE };
      }

      if (now().getTime() >= draft.expiresAt.getTime()) {
        await deps.drafts.transition(caller(actor), draftId, 'pending', { status: 'expired', at: now() });
        await audit(actor, 'refused', {
          request: draft.requestText,
          tool: draft.tool,
          entityId: draftId,
          draft,
          reason: 'expired',
        });

        return { kind: 'expired' };
      }

      let finalArgs = draft.args;
      let next = draft.next;
      let current = draft.current;
      if (edit !== undefined) {
        const merged = tool.args.safeParse({ ...draft.args, ...edit });
        if (!merged.success) {
          return { kind: 'invalid', message: messageOf(merged.error) };
        }
        try {
          const prepared = await tool.prepare(toolContext(actor, '24h'), merged.data);
          finalArgs = prepared.args;
          next = prepared.next;
          current = prepared.current;
        } catch (error) {
          if (!isRefusal(error)) {
            throw error;
          }

          return { kind: 'invalid', message: messageOf(error) };
        }
      }
      const changed = JSON.stringify(finalArgs) !== JSON.stringify(draft.args);
      const shown = { ...draft, args: finalArgs, next, current };

      if (!tool.permitted(actor)) {
        await deps.drafts.transition(caller(actor), draftId, 'pending', { status: 'refused', at: now() });
        await audit(actor, 'refused', {
          request: draft.requestText,
          tool: draft.tool,
          entityId: draftId,
          draft: shown,
          reason: 'forbidden',
        });

        return { kind: 'refused', message: ASSISTANT_FORBIDDEN_MESSAGE };
      }

      // Claim the draft before the write, so two confirms cannot both run it.
      const claimed: DraftStatus = changed ? 'changed' : 'confirmed';
      const claimedAt = now();
      const won = await deps.drafts.transition(caller(actor), draftId, 'pending', {
        status: claimed,
        at: claimedAt,
        decisionArgs: changed ? finalArgs : null,
      });
      if (!won) {
        const latest = await deps.drafts.find(caller(actor), draftId);

        return { kind: 'already_decided', status: latest?.status ?? 'pending' };
      }

      const refuse = async (reason: string, message: string): Promise<ConfirmOutcome> => {
        await deps.drafts.transition(caller(actor), draftId, claimed, { status: 'refused', at: now() });
        await audit(actor, 'refused', {
          request: draft.requestText,
          tool: draft.tool,
          entityId: draftId,
          draft: shown,
          reason,
        });

        return { kind: 'refused', message };
      };

      let result;
      try {
        result = await tool.run(toolContext(actor, '24h'), finalArgs);
      } catch (error) {
        if (isRefusal(error)) {
          return refuse(
            isHttpError(error) ? 'forbidden' : 'tool_error',
            isHttpError(error) ? ASSISTANT_FORBIDDEN_MESSAGE : messageOf(error),
          );
        }
        await refuse('error', 'The change could not be saved. Nothing was changed.');
        throw error;
      }
      if (!result.ok) {
        return refuse('business_refusal', result.message);
      }

      await deps.drafts.transition(caller(actor), draftId, claimed, {
        status: claimed,
        at: claimedAt,
        decisionArgs: changed ? finalArgs : null,
        resultId: result.resultId,
      });
      await audit(actor, changed ? 'changed' : 'confirmed', {
        request: draft.requestText,
        tool: draft.tool,
        entityId: draftId,
        draft: shown,
        result: result.resultId,
      });

      return changed
        ? { kind: 'changed', resultId: result.resultId }
        : { kind: 'confirmed', resultId: result.resultId };
    },

    async setEnabled(actor, enabled) {
      const request = enabled ? 'turn the assistant on' : 'turn the assistant off';
      if (actor.role !== 'owner') {
        await audit(actor, 'refused', { request, tool: null, entityId: 'kill_switch', reason: 'owner_only' });

        throw forbidden('Only the camp owner can change the assistant setting.');
      }
      await deps.killSwitch.setEnabled(caller(actor), enabled);
      await audit(actor, 'confirmed', { request, tool: null, entityId: actor.orgId, result: null, enabled });
    },
  };

  return service;
}
