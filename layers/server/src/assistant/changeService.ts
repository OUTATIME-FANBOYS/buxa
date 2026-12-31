import type { Actor } from '@buxa/domain';
import { toolAllowed, RULES, type Wired } from './catalogue';
import { CHANGE_TOOLS, namesById, type ChangeItem, type ChangePlan, type ChangeTool } from './changeTools';
import { asSeen, finalState, isUnderWay, LEAVE_OUT, PAUSE_TTL_MS, type Run, type RunStep } from './run';
import { AssistantToolError } from './toolKit';
import type { ToolContext, ToolName } from './tools';
import { isHttpError } from '../shared/http/errors';
import { logError } from '../shared/log';
import {
  ASSISTANT_DRAFT_TTL_MS,
  type AssistantAudit,
  type AssistantCaller,
  type DraftRecord,
  type DraftStore,
  type KillSwitchStore,
} from './types';

/**
 * Propose, then apply. A proposal is stored as a draft and nothing else is written. Apply is a button on the person's screen: it
 * claims the draft once, so a retry or a second tab cannot run it twice, then makes the ticked items one at a time, each through
 * the screen's own service. One item that fails or has changed does not stop the others. The model has no way to call apply.
 */

/** A proposal as the screen shows it. What apply needs stays on the server. */
export interface ChangeView {
  draftId: string;
  tool: string;
  title: string;
  items: Array<Pick<ChangeItem, 'key' | 'label' | 'changes' | 'note' | 'boardId' | 'taskId'>>;
  blocked: ChangePlan['blocked'];
  expiresAt: string;
}

export interface ItemResult {
  key: string;
  label: string;
  state: 'done' | 'skipped' | 'failed';
  message?: string;
}

export type ChangeState =
  | { state: 'pending'; change: ChangeView; run: Run | null }
  | { state: 'applied'; title: string; run: Run; results: ItemResult[]; undoUntil: string | null }
  | { state: 'closed'; message: string };

export type ApplyOutcome =
  | { kind: 'applied'; run: Run; results: ItemResult[]; undoUntil: string | null }
  | { kind: 'paused'; run: Run }
  | { kind: 'refused'; message: string };

export const CHANGE_UNDO_MS = 10 * 60 * 1000;
/** Words that can mean more than one day. The chosen date is pointed out when the request uses them. */
const AMBIGUOUS =
  /\b(next|this|coming)\s+(mon|tues?|wednes|thurs?|fri|satur|sun)(day)?\b|\b(weekend|end of (the )?(week|month))\b/i;
const DATE_FIELDS = ['Due', 'First day', 'Last day'];

export interface ChangeService {
  propose(ctx: ToolContext, tool: ChangeTool, args: Record<string, unknown>, request: string): Promise<ChangeView>;
  apply(
    ctx: ToolContext,
    draftId: string,
    keys: readonly string[],
    answer?: { key: string; choice: string },
  ): Promise<ApplyOutcome>;
  /** The run as it stands, or null when there is none. */
  progress(ctx: ToolContext, draftId: string): Promise<Run | null>;
  /** Ends a run before its next step, or ends a paused one with nothing saved. */
  stop(actor: Actor, draftId: string): Promise<boolean>;
  /** Puts the applied items back, within ten minutes, skipping any edited since. */
  undo(ctx: ToolContext, draftId: string): Promise<ApplyOutcome>;
  discard(actor: Actor, draftId: string): Promise<boolean>;
  /** A follow-up proposed again: the earlier pending one can no longer be applied. */
  supersede(actor: Actor, draftId: string): Promise<boolean>;
  state(ctx: ToolContext, draftId: string): Promise<ChangeState>;
}

export interface ChangeServiceDeps {
  drafts: DraftStore;
  killSwitch: KillSwitchStore;
  audit: AssistantAudit;
  enabled: (actor: Actor) => Promise<boolean>;
  wired: Wired;
  now: () => Date;
  newId: () => string;
}

interface Stored {
  title: string;
  items: ChangeItem[];
  blocked: ChangePlan['blocked'];
  /** For a tool that can create or change: the argument that says which, so the camp's switch is checked again on Apply. */
  args?: Record<string, unknown>;
}

const resultsOf = (run: Run): ItemResult[] =>
  run.steps.map(step => ({
    key: step.key,
    label: step.label,
    state: step.state === 'done' ? 'done' : step.skipped || step.state === 'waiting' ? 'skipped' : 'failed',
    message: step.state === 'waiting' ? 'Not started.' : step.message,
  }));

interface Saved {
  undo?: Array<{ key: string; token: Record<string, unknown> }>;
}

const undoUntil = (tool: ChangeTool, undoable: number, at: Date): string | null =>
  tool.undo && undoable > 0 ? new Date(at.getTime() + CHANGE_UNDO_MS).toISOString() : null;
const toolOf = (name: string): ChangeTool | undefined => CHANGE_TOOLS.find(tool => tool.name === name);
/** Children's names are not stored in a proposal: they are looked up again when it is shown. */
const namesChildren = (name: string) => RULES[name as ToolName]?.area === 'placement';

/** Which record a create-or-change tool was asked to edit, as a mark only: no name is stored. */
function editsOf(tool: string, args: unknown): Record<string, unknown> | undefined {
  const { edits } = RULES[tool as ToolName];

  return edits && (args as Record<string, unknown>)[edits] !== undefined ? { [edits]: true } : edits ? {} : undefined;
}
const EXPIRED = 'This proposal has expired. Ask again.';

export function createChangeService(deps: ChangeServiceDeps): ChangeService {
  const caller = (actor: Actor): AssistantCaller => ({ userId: actor.userId, orgId: actor.orgId });
  const allowed = async (actor: Actor, tool: string, args?: Record<string, unknown>) =>
    toolAllowed(tool as ToolName, actor, deps.wired, await deps.killSwitch.switches(caller(actor)), args);

  async function record(
    actor: Actor,
    draft: DraftRecord,
    action: 'assistant.propose' | 'assistant.apply' | 'assistant.undo' | 'assistant.discard' | 'assistant.refuse',
    result: string,
    keys: string[],
  ) {
    await deps.audit.record({
      actor: caller(actor),
      action,
      entityId: draft.id,
      data: {
        via: 'camp_assistant',
        request: draft.requestText,
        tool: draft.tool,
        // Record ids only: what was proposed or applied, without repeating any name.
        draft: { args: { items: keys }, current: null, next: null },
        decision: result,
        reason: null,
        result,
      },
    });
  }

  async function find(actor: Actor, draftId: string) {
    const draft = await deps.drafts.find(caller(actor), draftId);

    return draft && toolOf(draft.tool) ? { draft, stored: draft.next as Stored } : null;
  }

  async function viewOf(ctx: ToolContext, draft: DraftRecord, stored: Stored): Promise<ChangeView> {
    const names = namesChildren(draft.tool) ? new Map((await namesById(ctx)).map(p => [p.id, p.name])) : null;

    return {
      draftId: draft.id,
      tool: draft.tool,
      title: stored.title,
      items: stored.items.map(({ key, label, changes, note, boardId, taskId }) => ({
        key,
        label: names ? (names.get(key) ?? 'A child') : label,
        changes,
        note,
        boardId,
        taskId,
      })),
      blocked: stored.blocked,
      expiresAt: draft.expiresAt.toISOString(),
    };
  }

  /** A saved run with its labels, children's looked up again, and a cut-off run shown as it stands. */
  async function labelled(ctx: ToolContext, draft: DraftRecord, stored: Stored, run: Run): Promise<Run> {
    const view = await viewOf(ctx, draft, stored);
    const labels = new Map(view.items.map(item => [item.key, item.label]));

    return asSeen(
      { ...run, steps: run.steps.map(step => ({ ...step, label: labels.get(step.key) ?? step.label })) },
      deps.now(),
    );
  }

  return {
    async propose(ctx, tool, args, request) {
      const plan = await tool.plan(ctx, args);
      const at = deps.now();
      const hidden = namesChildren(tool.name);
      const unsure = AMBIGUOUS.test(request);
      const items = plan.items.map(item => {
        const date = unsure ? item.changes.find(c => DATE_FIELDS.includes(c.field)) : undefined;
        const note = date ? `Read as ${date.to}. Check that is the day you meant.` : undefined;

        return { ...item, note: [item.note, note].filter(Boolean).join(' ') || undefined };
      });
      const stored: Stored = {
        title: plan.title,
        args: editsOf(tool.name, args),
        items: items.map(item => (hidden ? { ...item, label: '' } : item)),
        blocked: hidden ? plan.blocked.map(b => ({ ...b, label: 'A child' })) : plan.blocked,
      };
      const draft: DraftRecord = {
        id: deps.newId(),
        orgId: ctx.actor.orgId,
        userId: ctx.actor.userId,
        requestText: request,
        tool: tool.name,
        // The model's own arguments can hold names, so they are not kept: the items below carry ids.
        args: {},
        summary: plan.title,
        current: null,
        next: stored,
        status: 'pending',
        createdAt: at,
        expiresAt: new Date(at.getTime() + ASSISTANT_DRAFT_TTL_MS),
        decidedAt: null,
        decisionArgs: null,
        resultId: null,
      };
      await deps.drafts.insert(draft);
      await record(
        ctx.actor,
        draft,
        'assistant.propose',
        'proposed',
        plan.items.map(item => item.key),
      );
      const view = await viewOf(ctx, draft, stored);

      // The first showing has the names in hand, blocked ones included.
      return { ...view, blocked: plan.blocked };
    },

    async apply(ctx, draftId, keys, answer) {
      const { actor } = ctx;
      const refused = (message: string): ApplyOutcome => ({ kind: 'refused', message });
      const found = await find(actor, draftId);
      if (!found) {
        return refused('That proposal was not found.');
      }
      const { draft, stored } = found;
      if (draft.status !== 'pending') {
        return refused('This proposal has already been decided.');
      }
      if (!(await deps.enabled(actor)) || !(await allowed(actor, draft.tool, stored.args))) {
        await record(actor, draft, 'assistant.refuse', 'refused', []);

        return refused('You can no longer make this change.');
      }
      const paused = draft.run as Run | null | undefined;
      const now = deps.now().getTime();
      const expired =
        paused?.state === 'needs_input'
          ? now >= Date.parse(paused.updatedAt) + PAUSE_TTL_MS
          : now >= draft.expiresAt.getTime();
      if (expired) {
        await deps.drafts.transition(caller(actor), draftId, 'pending', { status: 'expired', at: deps.now() });

        return refused(EXPIRED);
      }
      // A paused run goes on with the items that were ticked when it started.
      const ticked = paused?.state === 'needs_input' ? paused.keys : [...keys];
      const chosen = stored.items.filter(item => ticked.includes(item.key));
      if (chosen.length === 0) {
        return refused('Tick at least one change.');
      }
      const tool = toolOf(draft.tool)!;
      const shown = await viewOf(ctx, draft, stored);
      const run: Run = {
        state: 'checking',
        steps: chosen.map(item => ({
          key: item.key,
          label: shown.items.find(entry => entry.key === item.key)?.label ?? item.label,
          group: item.changes.find(c => c.field === 'Group')?.to,
          state: 'waiting',
        })),
        answers: { ...paused?.answers, ...(answer ? { [answer.key]: answer.choice } : {}) },
        keys: ticked,
        updatedAt: deps.now().toISOString(),
      };
      const save = () => {
        run.updatedAt = deps.now().toISOString();
        const steps = namesChildren(draft.tool) ? run.steps.map(step => ({ ...step, label: '' })) : run.steps;

        return deps.drafts.saveRun(caller(actor), draftId, { ...run, steps });
      };
      const leave = (step: RunStep) => Object.assign(step, { state: 'failed', skipped: true, message: 'Left out.' });

      // Checks come first: a question is asked before anything is saved.
      const ready: Array<{ item: ChangeItem; step: RunStep }> = [];
      for (const [index, item] of chosen.entries()) {
        const step = run.steps[index];
        const reply = run.answers[item.key];
        if (reply === LEAVE_OUT) {
          leave(step);
          continue;
        }
        const checked = tool.check ? await tool.check(ctx, item, reply) : { item };
        if ('question' in checked) {
          step.state = 'needs_you';
          run.state = 'needs_input';
          run.question = {
            key: item.key,
            text: `${step.label}: ${checked.question}`,
            choices: [...checked.choices, { id: LEAVE_OUT, label: 'Leave this one out' }],
          };
          await save();

          return { kind: 'paused', run };
        }
        ready.push({ item: checked.item, step });
      }

      // Claimed once: a second press or a retry cannot apply any item again.
      if (!(await deps.drafts.transition(caller(actor), draftId, 'pending', { status: 'confirmed', at: deps.now() }))) {
        return refused('This proposal has already been decided.');
      }
      run.state = 'applying';
      await save();
      const tokens: Array<{ key: string; token: Record<string, unknown> }> = [];
      let stopped = false;
      for (const { item, step } of ready) {
        stopped = (await deps.drafts.find(caller(actor), draftId))?.stopRequested === true;
        if (stopped) {
          break;
        }
        step.state = 'running';
        await save();
        try {
          const result = await tool.apply(ctx, item);
          if (result.state === 'done') {
            step.state = 'done';
            if (result.undo) {
              tokens.push({ key: item.key, token: result.undo });
            }
          } else {
            Object.assign(step, { state: 'failed', message: result.message, skipped: result.state === 'skipped' });
          }
        } catch (error) {
          const expected = isHttpError(error) || error instanceof AssistantToolError;
          if (!expected) {
            logError('assistant: applying an item failed', error);
          }
          Object.assign(step, { state: 'failed', message: expected ? error.message : 'That did not save.' });
        }
        await save();
      }
      run.state = finalState(run.steps, stopped);
      await save();
      const at = deps.now();
      const results = resultsOf(run);
      await deps.drafts.transition(caller(actor), draftId, 'confirmed', {
        status: 'confirmed',
        at,
        decisionArgs: { undo: tokens },
      });
      const done = results.filter(r => r.state === 'done');
      await record(
        actor,
        draft,
        'assistant.apply',
        `${done.length} done, ${results.length - done.length} not done${stopped ? ', stopped' : ''}`,
        done.map(r => r.key),
      );

      return { kind: 'applied', run, results, undoUntil: undoUntil(tool, tokens.length, at) };
    },

    async progress(ctx, draftId) {
      const found = await find(ctx.actor, draftId);

      return found?.draft.run ? labelled(ctx, found.draft, found.stored, found.draft.run as unknown as Run) : null;
    },

    async stop(actor, draftId) {
      const found = await find(actor, draftId);
      const run = found?.draft.run as Run | null | undefined;
      if (!found || !run) {
        return false;
      }
      if (run.state === 'needs_input' && found.draft.status === 'pending') {
        const moved = await deps.drafts.transition(caller(actor), draftId, 'pending', {
          status: 'discarded',
          at: deps.now(),
        });
        if (moved) {
          await record(actor, found.draft, 'assistant.discard', 'stopped before anything was saved', []);
        }

        return moved;
      }
      if (!isUnderWay(run)) {
        return false;
      }
      await deps.drafts.requestStop(caller(actor), draftId);

      return true;
    },

    async undo(ctx, draftId) {
      const { actor } = ctx;
      const refused = (message: string): ApplyOutcome => ({ kind: 'refused', message });
      const found = await find(actor, draftId);
      const saved = found?.draft.decisionArgs as Saved | null | undefined;
      const tool = found ? toolOf(found.draft.tool) : undefined;
      if (!found || !tool?.undo || found.draft.status !== 'confirmed' || !saved?.undo?.length) {
        return refused('There is nothing to undo.');
      }
      if (!(await deps.enabled(actor)) || !(await allowed(actor, found.draft.tool, found.stored.args))) {
        return refused('You can no longer make this change.');
      }
      const decided = found.draft.decidedAt ?? found.draft.createdAt;
      if (deps.now().getTime() > decided.getTime() + CHANGE_UNDO_MS) {
        return refused('It is too late to undo this.');
      }
      if (!(await deps.drafts.transition(caller(actor), draftId, 'confirmed', { status: 'undone', at: deps.now() }))) {
        return refused('This has already been undone.');
      }
      const results: ItemResult[] = [];
      const shown = await labelled(ctx, found.draft, found.stored, found.draft.run as unknown as Run);
      for (const { key, token } of saved.undo) {
        const label = shown.steps.find(step => step.key === key)?.label ?? 'A record';

        try {
          const result = await tool.undo(ctx, token);
          results.push({
            key,
            label,
            state: result.state,
            ...('message' in result ? { message: result.message } : {}),
          });
        } catch (error) {
          if (!isHttpError(error) && !(error instanceof AssistantToolError)) {
            logError('assistant: undoing an item failed', error);
          }
          results.push({ key, label, state: 'failed', message: 'That could not be put back.' });
        }
      }
      const back = results.filter(r => r.state === 'done').map(r => r.key);
      await record(actor, found.draft, 'assistant.undo', `${back.length} of ${results.length} put back`, back);

      return { kind: 'applied', run: shown, results, undoUntil: null };
    },

    async discard(actor, draftId) {
      const found = await find(actor, draftId);
      if (!found) {
        return false;
      }
      const moved = await deps.drafts.transition(caller(actor), draftId, 'pending', {
        status: 'discarded',
        at: deps.now(),
      });
      if (moved) {
        await record(actor, found.draft, 'assistant.discard', 'discarded', []);
      }

      return moved;
    },

    async supersede(actor, draftId) {
      const found = await find(actor, draftId);
      if (!found) {
        return false;
      }

      return deps.drafts.transition(caller(actor), draftId, 'pending', { status: 'superseded', at: deps.now() });
    },

    async state(ctx, draftId) {
      const found = await find(ctx.actor, draftId);
      if (!found) {
        return { state: 'closed', message: 'That proposal is no longer available.' };
      }
      const { draft, stored } = found;
      const run = draft.run ? await labelled(ctx, draft, stored, draft.run as unknown as Run) : null;
      if (draft.status === 'pending') {
        const until =
          run?.state === 'needs_input' ? Date.parse(run.updatedAt) + PAUSE_TTL_MS : draft.expiresAt.getTime();

        return deps.now().getTime() < until
          ? { state: 'pending', change: await viewOf(ctx, draft, stored), run }
          : { state: 'closed', message: EXPIRED };
      }
      if (draft.status === 'confirmed' && run) {
        const tool = toolOf(draft.tool)!;
        const saved = draft.decisionArgs as Saved | null;
        const until = undoUntil(tool, saved?.undo?.length ?? 0, draft.decidedAt ?? draft.createdAt);

        return {
          state: 'applied',
          title: stored.title,
          run,
          results: resultsOf(run),
          undoUntil: until && deps.now().getTime() < Date.parse(until) ? until : null,
        };
      }
      const closed: Record<string, string> = {
        superseded: 'Replaced by a later proposal.',
        undone: 'These changes were undone.',
      };

      return { state: 'closed', message: closed[draft.status] ?? 'Discarded or stopped. Nothing changed.' };
    },
  };
}
