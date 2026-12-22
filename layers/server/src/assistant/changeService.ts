import type { Actor } from '@buxa/domain';
import { toolAllowed, RULES, type Wired } from './catalogue';
import { CHANGE_TOOLS, namesById, type ChangeItem, type ChangePlan, type ChangeTool } from './changeTools';
import { AssistantToolError } from './toolKit';
import type { ToolContext, ToolName } from './tools';
import { isHttpError } from '../shared/http/errors';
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
  | { state: 'pending'; change: ChangeView }
  | { state: 'applied'; title: string; results: ItemResult[] }
  | { state: 'closed'; message: string };

export type ApplyOutcome = { kind: 'applied'; results: ItemResult[] } | { kind: 'refused'; message: string };

export interface ChangeService {
  propose(ctx: ToolContext, tool: ChangeTool, args: Record<string, unknown>, request: string): Promise<ChangeView>;
  apply(ctx: ToolContext, draftId: string, keys: readonly string[]): Promise<ApplyOutcome>;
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
}

const toolOf = (name: string): ChangeTool | undefined => CHANGE_TOOLS.find(tool => tool.name === name);
/** Children's names are not stored in a proposal: they are looked up again when it is shown. */
const namesChildren = (name: string) => RULES[name as ToolName]?.area === 'placement';
const EXPIRED = 'This proposal has expired. Ask again.';

export function createChangeService(deps: ChangeServiceDeps): ChangeService {
  const caller = (actor: Actor): AssistantCaller => ({ userId: actor.userId, orgId: actor.orgId });
  const allowed = (actor: Actor, tool: string) => toolAllowed(tool as ToolName, actor, deps.wired);

  async function record(
    actor: Actor,
    draft: DraftRecord,
    action: 'assistant.propose' | 'assistant.apply' | 'assistant.discard' | 'assistant.refuse',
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

  return {
    async propose(ctx, tool, args, request) {
      const plan = await tool.plan(ctx, args);
      const at = deps.now();
      const hidden = namesChildren(tool.name);
      const stored: Stored = {
        title: plan.title,
        items: plan.items.map(item => (hidden ? { ...item, label: '' } : item)),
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

    async apply(ctx, draftId, keys) {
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
      if (!(await deps.enabled(actor)) || !allowed(actor, draft.tool)) {
        await record(actor, draft, 'assistant.refuse', 'refused', []);

        return refused('You can no longer make this change.');
      }
      if (deps.now().getTime() >= draft.expiresAt.getTime()) {
        await deps.drafts.transition(caller(actor), draftId, 'pending', { status: 'expired', at: deps.now() });

        return refused(EXPIRED);
      }
      const chosen = stored.items.filter(item => keys.includes(item.key));
      if (chosen.length === 0) {
        return refused('Tick at least one change.');
      }
      if (!(await deps.drafts.transition(caller(actor), draftId, 'pending', { status: 'confirmed', at: deps.now() }))) {
        return refused('This proposal has already been decided.');
      }
      const tool = toolOf(draft.tool)!;
      const shown = await viewOf(ctx, draft, stored);
      const results: ItemResult[] = [];
      for (const item of chosen) {
        const label = shown.items.find(entry => entry.key === item.key)?.label ?? item.label;
        try {
          const result = await tool.apply(ctx, item);
          results.push({
            key: item.key,
            label,
            state: result.state,
            ...('message' in result ? { message: result.message } : {}),
          });
        } catch (error) {
          const expected = isHttpError(error) || error instanceof AssistantToolError;
          if (!expected) {
            console.error('assistant: applying an item failed', error);
          }
          results.push({
            key: item.key,
            label,
            state: 'failed',
            message: expected ? error.message : 'That did not save.',
          });
        }
      }
      await deps.drafts.transition(caller(actor), draftId, 'confirmed', {
        status: 'confirmed',
        at: deps.now(),
        decisionArgs: {
          results: results.map(({ label, ...rest }) => (namesChildren(draft.tool) ? rest : { label, ...rest })),
        },
      });
      const done = results.filter(r => r.state === 'done');
      await record(
        actor,
        draft,
        'assistant.apply',
        `${done.length} done, ${results.length - done.length} not done`,
        done.map(r => r.key),
      );

      return { kind: 'applied', results };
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
      if (draft.status === 'pending') {
        return deps.now().getTime() < draft.expiresAt.getTime()
          ? { state: 'pending', change: await viewOf(ctx, draft, stored) }
          : { state: 'closed', message: EXPIRED };
      }
      if (draft.status === 'confirmed') {
        const saved = (draft.decisionArgs as { results?: Array<Partial<ItemResult>> } | null)?.results ?? [];

        return {
          state: 'applied',
          title: stored.title,
          results: saved.map(r => ({ label: 'A child', ...r }) as ItemResult),
        };
      }

      return {
        state: 'closed',
        message: draft.status === 'superseded' ? 'Replaced by a later proposal.' : 'Discarded. Nothing changed.',
      };
    },
  };
}
