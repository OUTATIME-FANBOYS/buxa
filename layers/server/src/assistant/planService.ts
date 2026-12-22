import { can, type Actor } from '@buxa/domain';
import { PlanInputSchema, type PlanCheck, type PlanInput, type PlanMissing } from '@buxa/contracts';
import type { ClassService } from '../classes/ClassService';
import { isHttpError } from '../shared/http/errors';
import { checkPlan, type ExistingDay, type Instructor, type PlanContext } from './plan';
import {
  ASSISTANT_DRAFT_TTL_MS,
  ASSISTANT_UNDO_MS,
  PLAN_TOOL,
  type AssistantAudit,
  type AssistantAuditEntry,
  type AssistantCaller,
  type DraftRecord,
  type DraftStore,
} from './types';

/**
 * Propose, confirm, discard and undo for a new session and its classes. Proposing saves only an expiring draft. Confirming is called by
 * the screen's button, never by the model, and goes through the same service calls as the New session and New class forms. Those calls
 * run inside one transaction, so a failure part way leaves nothing behind.
 */

export interface PlanView {
  draftId: string;
  input: PlanInput;
  checks: PlanCheck[];
  missing: PlanMissing[];
  instructors: Instructor[];
  rooms: string[];
  expiresAt: string;
}

export interface CreatedClass {
  id: string;
  name: string;
  /** The first day of the class, for a link to it. */
  classId: string | null;
}

export type ProposeOutcome = { kind: 'plan'; plan: PlanView } | { kind: 'refused'; message: string };

export type ConfirmPlanOutcome =
  | { kind: 'created'; sessionId: string; sessionName: string; classes: CreatedClass[]; undoUntil: string }
  | { kind: 'blocked'; checks: PlanCheck[]; missing: PlanMissing[] }
  | { kind: 'refused'; message: string }
  | { kind: 'expired' }
  | { kind: 'not_found' };

/** A draft as it stands now, for a chat that is opened again. */
export type PlanState =
  | { state: 'pending'; plan: PlanView }
  | { state: 'created'; draftId: string; created: Extract<ConfirmPlanOutcome, { kind: 'created' }> }
  | { state: 'closed'; message: string };

export type SimpleOutcome = { kind: 'done' } | { kind: 'refused'; message: string } | { kind: 'not_found' };

export interface PlanService {
  /** Who may draft and create: the camp's admins and owner, who also hold classes:manage. */
  permitted(actor: Actor): boolean;
  propose(actor: Actor, input: unknown, request: string): Promise<ProposeOutcome>;
  confirm(actor: Actor, draftId: string, edited?: unknown): Promise<ConfirmPlanOutcome>;
  discard(actor: Actor, draftId: string): Promise<SimpleOutcome>;
  undo(actor: Actor, draftId: string): Promise<SimpleOutcome>;
  state(actor: Actor, draftId: string): Promise<PlanState>;
  /** Closes a pending draft that a newer one replaces. False when it was already decided. */
  supersede(actor: Actor, draftId: string): Promise<boolean>;
}

const CLOSED: Record<string, string> = {
  discarded: 'Draft discarded. Nothing was created.',
  superseded: 'Replaced by a newer draft.',
  expired: 'This draft expired. Nothing was created.',
  undone: 'Undone. The session and its classes were removed.',
  refused: 'Not created: saving it failed.',
};

export interface PlanServiceDeps {
  classes: ClassService;
  drafts: DraftStore;
  audit: AssistantAudit;
  instructors: (actor: Actor) => Promise<Instructor[]>;
  timezoneOf: (actor: AssistantCaller) => Promise<string>;
  /** The camp switch and the role switch together. */
  enabledFor: (actor: Actor) => Promise<boolean>;
  /** Runs the work as one database transaction: it all commits, or none of it does. */
  atomically: <T>(actor: AssistantCaller, work: () => Promise<T>) => Promise<T>;
  now: () => Date;
  newId: () => string;
}

/** Thrown inside the transaction so it rolls back; the message is what the person reads. */
class CreateRefused extends Error {}

const NOT_ALLOWED = 'Only a camp admin can create sessions and classes with the assistant.';
const OFF = 'The assistant is turned off.';

export const mayPlan = (actor: Actor): boolean =>
  (actor.role === 'owner' || actor.role === 'admin') && can(actor, 'classes:manage');

export function createPlanService(deps: PlanServiceDeps): PlanService {
  const caller = (actor: Actor): AssistantCaller => ({ userId: actor.userId, orgId: actor.orgId });

  async function record(
    actor: Actor,
    action: AssistantAuditEntry['action'],
    draft: Pick<DraftRecord, 'id' | 'requestText' | 'args'>,
    result: string,
    detail: string | null = null,
  ): Promise<void> {
    await deps.audit.record({
      actor: caller(actor),
      action,
      entityId: draft.id,
      data: {
        via: 'camp_assistant',
        request: draft.requestText,
        tool: PLAN_TOOL,
        draft: { args: draft.args, current: null, next: null },
        decision: result,
        reason: detail,
        result,
      },
    });
  }

  function value<T>(outcome: { ok: true; value: T } | { ok: false; failure: { message: string } }): T {
    if (!outcome.ok) {
      throw new Error(outcome.failure.message);
    }

    return outcome.value;
  }

  async function context(actor: Actor): Promise<PlanContext> {
    const [timeZone, instructors, sessions] = await Promise.all([
      deps.timezoneOf(caller(actor)),
      deps.instructors(actor),
      deps.classes.listSessions(actor).then(value),
    ]);
    const existing: ExistingDay[] = [];
    for (const session of sessions) {
      for (const c of value(await deps.classes.listClasses(actor, session.id))) {
        if (c.occurrenceStatus !== 'cancelled') {
          existing.push({
            startsAt: c.startsAt,
            endsAt: c.endsAt,
            location: c.location,
            className: c.name,
            instructorIds: c.instructorIds,
          });
        }
      }
    }

    return { timeZone, instructors, sessionNames: sessions.map(s => s.name), existing };
  }

  const roomsOf = (c: PlanContext) => [...new Set(c.existing.map(day => day.location))].sort();

  /** The person's own draft, still pending and in time. */
  async function open(actor: Actor, draftId: string) {
    const draft = await deps.drafts.find(caller(actor), draftId);
    if (!draft || draft.tool !== PLAN_TOOL) {
      return { ok: false as const, outcome: { kind: 'not_found' as const } };
    }
    if (draft.status !== 'pending') {
      return { ok: false as const, outcome: { kind: 'refused' as const, message: 'This draft was already decided.' } };
    }

    return { ok: true as const, draft };
  }

  /** Why a created session can no longer be undone, or null when it can. */
  async function inUse(actor: Actor, sessionId: string, seriesIds: readonly string[]): Promise<string | null> {
    const series = value(await deps.classes.listSeries(actor, sessionId));
    for (const s of series) {
      const enrolments = s.anchorClassId ? value(await deps.classes.listEnrolments(actor, s.anchorClassId)) : [];
      if (enrolments.some(e => e.status !== 'cancelled')) {
        return "Can't be undone: it has enrolments.";
      }
    }
    const session = value(await deps.classes.getSession(actor, sessionId));
    if (session.status !== 'draft') {
      return "Can't be undone: the session is no longer a draft.";
    }
    if (series.some(s => !seriesIds.includes(s.id))) {
      return "Can't be undone: classes were added to the session.";
    }
    const impact = value(await deps.classes.sessionDeleteImpact(actor, sessionId));
    if (impact.groups + impact.rooms + impact.assignments + impact.formLinks > 0) {
      return "Can't be undone: groups, placements or forms were added to it.";
    }

    return null;
  }

  const viewOf = (draft: DraftRecord, checked: ReturnType<typeof checkPlan>, current: PlanContext): PlanView => ({
    draftId: draft.id,
    input: checked.input,
    checks: checked.checks,
    missing: checked.missing,
    instructors: [...current.instructors],
    rooms: roomsOf(current),
    expiresAt: draft.expiresAt.toISOString(),
  });

  /** What a confirmed draft made, or why it can no longer be shown. */
  async function createdState(actor: Actor, draft: DraftRecord): Promise<PlanState> {
    const session = draft.resultId ? await deps.classes.getSession(actor, draft.resultId) : null;
    if (!session?.ok || !draft.decidedAt) {
      return { state: 'closed', message: 'Created, and since removed.' };
    }
    const ids = (draft.decisionArgs?.seriesIds as string[] | undefined) ?? [];
    const series = value(await deps.classes.listSeries(actor, session.value.id));

    return {
      state: 'created',
      draftId: draft.id,
      created: {
        kind: 'created',
        sessionId: session.value.id,
        sessionName: session.value.name,
        classes: series
          .filter(s => ids.includes(s.id))
          .map(s => ({ id: s.id, name: s.name, classId: s.anchorClassId ?? null })),
        undoUntil: new Date(draft.decidedAt.getTime() + ASSISTANT_UNDO_MS).toISOString(),
      },
    };
  }

  return {
    permitted: mayPlan,

    async state(actor, draftId) {
      const draft = await deps.drafts.find(caller(actor), draftId);
      if (!draft || draft.tool !== PLAN_TOOL) {
        return { state: 'closed', message: 'This draft is no longer available.' };
      }
      if (draft.status === 'confirmed' || draft.status === 'changed') {
        return createdState(actor, draft);
      }
      if (draft.status !== 'pending' || deps.now().getTime() >= draft.expiresAt.getTime()) {
        return { state: 'closed', message: CLOSED[draft.status] ?? CLOSED.expired ?? '' };
      }
      const parsed = PlanInputSchema.safeParse(draft.args);
      if (!parsed.success || !mayPlan(actor)) {
        return { state: 'closed', message: 'Not created.' };
      }
      const current = await context(actor);

      return { state: 'pending', plan: viewOf(draft, checkPlan(parsed.data, current), current) };
    },

    async supersede(actor, draftId) {
      const found = await open(actor, draftId);
      if (!found.ok) {
        return false;
      }
      const moved = await deps.drafts.transition(caller(actor), draftId, 'pending', {
        status: 'superseded',
        at: deps.now(),
      });
      if (moved) {
        await record(actor, 'assistant.discard', found.draft, 'superseded');
      }

      return moved;
    },

    async propose(actor, raw, request) {
      if (!mayPlan(actor)) {
        return { kind: 'refused', message: NOT_ALLOWED };
      }
      const parsed = PlanInputSchema.safeParse(raw);
      if (!parsed.success) {
        return { kind: 'refused', message: parsed.error.issues[0]?.message ?? 'That plan is not valid.' };
      }
      const current = await context(actor);
      const checked = checkPlan(parsed.data, current);
      const at = deps.now();
      const draft: DraftRecord = {
        id: deps.newId(),
        orgId: actor.orgId,
        userId: actor.userId,
        requestText: request,
        tool: PLAN_TOOL,
        args: { ...checked.input },
        summary: `Create session "${checked.input.name ?? 'untitled'}" with ${checked.input.classes.length} classes`,
        current: null,
        next: null,
        status: 'pending',
        createdAt: at,
        expiresAt: new Date(at.getTime() + ASSISTANT_DRAFT_TTL_MS),
        decidedAt: null,
        decisionArgs: null,
        resultId: null,
      };
      await deps.drafts.insert(draft);
      await record(actor, 'assistant.propose', draft, 'proposed');

      return { kind: 'plan', plan: viewOf(draft, checked, current) };
    },

    async confirm(actor, draftId, edited) {
      const found = await open(actor, draftId);
      if (!found.ok) {
        return found.outcome;
      }
      const { draft } = found;
      if (!mayPlan(actor)) {
        return { kind: 'refused', message: NOT_ALLOWED };
      }
      if (!(await deps.enabledFor(actor))) {
        return { kind: 'refused', message: OFF };
      }
      if (deps.now().getTime() >= draft.expiresAt.getTime()) {
        await deps.drafts.transition(caller(actor), draftId, 'pending', { status: 'expired', at: deps.now() });

        return { kind: 'expired' };
      }
      const parsed = PlanInputSchema.safeParse(edited ?? draft.args);
      if (!parsed.success) {
        return { kind: 'refused', message: parsed.error.issues[0]?.message ?? 'That plan is not valid.' };
      }
      // The checks run again on the live data: something may have taken the room since the draft.
      const checked = checkPlan(parsed.data, await context(actor));
      if (!checked.records) {
        return { kind: 'blocked', checks: checked.checks, missing: checked.missing };
      }

      const changed = JSON.stringify(checked.input) !== JSON.stringify(draft.args);
      const status = changed ? 'changed' : 'confirmed';
      const at = deps.now();
      // Claim the draft before writing, so two clicks cannot both create.
      if (!(await deps.drafts.transition(caller(actor), draftId, 'pending', { status, at }))) {
        return { kind: 'refused', message: 'This draft was already decided.' };
      }
      const final = { ...draft, args: { ...checked.input } };
      const fail = async (message: string): Promise<ConfirmPlanOutcome> => {
        await deps.drafts.transition(caller(actor), draftId, status, { status: 'refused', at: deps.now() });
        await record(actor, 'assistant.create_session', final, 'refused', message);

        return { kind: 'refused', message };
      };

      const records = checked.records;
      let created: { session: { id: string; name: string }; classes: CreatedClass[] };
      try {
        // The session, its classes, the draft's result and the audit row are one transaction.
        created = await deps.atomically(caller(actor), async () => {
          const session = await deps.classes.createSession(actor, records.session);
          if (!session.ok) {
            throw new CreateRefused(session.failure.message);
          }
          const classes: CreatedClass[] = [];
          for (const input of records.series) {
            const series = await deps.classes.addSeries(actor, session.value.id, input);
            if (!series.ok) {
              throw new CreateRefused(`${series.failure.message} Nothing was created.`);
            }
            classes.push({ id: series.value.id, name: series.value.name, classId: series.value.anchorClassId ?? null });
          }
          await deps.drafts.transition(caller(actor), draftId, status, {
            status,
            at,
            resultId: session.value.id,
            decisionArgs: { ...checked.input, seriesIds: classes.map(c => c.id) },
          });
          await record(actor, 'assistant.create_session', final, 'created', session.value.id);

          return { session: session.value, classes };
        });
      } catch (error) {
        if (error instanceof CreateRefused) {
          return fail(error.message);
        }
        await fail('The classes could not be saved. Nothing was created.');
        throw error;
      }

      return {
        kind: 'created',
        sessionId: created.session.id,
        sessionName: created.session.name,
        classes: created.classes,
        undoUntil: new Date(at.getTime() + ASSISTANT_UNDO_MS).toISOString(),
      };
    },

    async discard(actor, draftId) {
      const found = await open(actor, draftId);
      if (!found.ok) {
        return found.outcome;
      }
      if (!(await deps.drafts.transition(caller(actor), draftId, 'pending', { status: 'discarded', at: deps.now() }))) {
        return { kind: 'refused', message: 'This draft was already decided.' };
      }
      await record(actor, 'assistant.discard', found.draft, 'discarded');

      return { kind: 'done' };
    },

    async undo(actor, draftId) {
      const draft = await deps.drafts.find(caller(actor), draftId);
      if (!draft || draft.tool !== PLAN_TOOL) {
        return { kind: 'not_found' };
      }
      const refuse = async (message: string): Promise<SimpleOutcome> => {
        await record(actor, 'assistant.undo', draft, 'refused', message);

        return { kind: 'refused', message };
      };
      if ((draft.status !== 'confirmed' && draft.status !== 'changed') || !draft.resultId || !draft.decidedAt) {
        return { kind: 'refused', message: 'There is nothing to undo.' };
      }
      if (!mayPlan(actor)) {
        return refuse(NOT_ALLOWED);
      }
      if (deps.now().getTime() >= draft.decidedAt.getTime() + ASSISTANT_UNDO_MS) {
        return refuse("Can't be undone: the 10 minutes have passed.");
      }
      const seriesIds = (draft.decisionArgs?.seriesIds as string[] | undefined) ?? [];
      try {
        const reason = await inUse(actor, draft.resultId, seriesIds);
        if (reason) {
          return await refuse(reason);
        }
        const session = value(await deps.classes.getSession(actor, draft.resultId));
        value(await deps.classes.deleteSessionWithClasses(actor, session.id, session.name));
      } catch (error) {
        if (isHttpError(error)) {
          return refuse(NOT_ALLOWED);
        }

        return refuse(error instanceof Error ? error.message : "Can't be undone.");
      }
      await deps.drafts.transition(caller(actor), draftId, draft.status, { status: 'undone', at: deps.now() });
      await record(actor, 'assistant.undo', draft, 'undone');

      return { kind: 'done' };
    },
  };
}
