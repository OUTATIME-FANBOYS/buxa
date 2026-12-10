import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import type { Actor } from '@buxa/domain';
import type { ClassService } from '../classes/ClassService';
import type { KanbanService } from '../kanban/KanbanService';
import { forbidden, isHttpError } from '../shared/http/errors';
import { AssistantToolError, findTool, type ReadTool, type ToolContext, type ToolName, type WriteTool } from './tools';
import type { AssistantModel } from './model';
import { buildModelRequest, fieldsDropped, type ToolResultInput } from './requestBuilder';
import { filtersOf, pageOf, signCursor, verifyCursor, type CursorBinding, type PageInfo } from './paging';
import {
  ASSISTANT_DISABLED_MESSAGE,
  ASSISTANT_DRAFT_TTL_MS,
  ASSISTANT_FORBIDDEN_MESSAGE,
  type AssistantAudit,
  type AssistantCaller,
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

export interface CampAssistant {
  /** Whether the camp has the assistant turned on. Anyone in the camp may read it. */
  status(actor: Actor): Promise<{ enabled: boolean }>;
  /** Reads the person's request. Reads run now; a change becomes a draft that waits for confirm. Nothing is written here. */
  ask(actor: Actor, request: string): Promise<AssistantOutcome>;
  /**
   * Confirms a draft and runs the same service call the screen makes. `edit` replaces some of the draft's fields first; the decision
   * is then `changed`. A draft cannot be confirmed after it expires, or once it has a decision.
   */
  confirm(actor: Actor, draftId: string, edit?: Record<string, unknown>): Promise<ConfirmOutcome>;
  /** The kill switch. Owner only; anyone else is refused and the refusal is audited. */
  setEnabled(actor: Actor, enabled: boolean): Promise<void>;
}

export interface CampAssistantDeps {
  classes: ClassService;
  kanban: KanbanService;
  model: AssistantModel;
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

  const toolContext = (actor: Actor): ToolContext => ({
    actor,
    classes: deps.classes,
    kanban: deps.kanban,
    childData: deps.childData ?? false,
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

  return {
    async status(actor) {
      return { enabled: await deps.killSwitch.isEnabled(caller(actor)) };
    },

    async ask(actor, request) {
      const text = request.trim();
      if (text.length === 0) {
        return { kind: 'unsupported', message: 'Type what you would like the assistant to do.' };
      }
      if (!(await deps.killSwitch.isEnabled(caller(actor)))) {
        await audit(actor, 'refused', { request: text, tool: null, entityId: 'request', reason: 'assistant_disabled' });

        return { kind: 'disabled', message: ASSISTANT_DISABLED_MESSAGE };
      }

      const turn = await deps.model.respond(buildModelRequest({ request: text }));
      const calls = turn.calls.map(call => ({ call, tool: findTool(call.tool) }));
      const unknown = calls.find(entry => !entry.tool);
      if (unknown) {
        return {
          kind: 'refused',
          message: await refuseRequest(actor, text, unknown.call.tool, 'unknown_tool', 'The assistant cannot do that.'),
        };
      }
      const writes = calls.filter(entry => entry.tool?.kind === 'write');
      if (writes.length > 1) {
        return {
          kind: 'refused',
          message: await refuseRequest(actor, text, null, 'multiple_changes', 'Ask for one change at a time.'),
        };
      }

      const ctx = toolContext(actor);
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
            message: await refuseRequest(actor, text, tool.name, 'invalid_cursor', 'That page link is not valid.'),
          };
        }
        const parsed = tool.args.safeParse(toolArgs);
        if (!parsed.success) {
          return {
            kind: 'refused',
            message: await refuseRequest(actor, text, tool.name, 'invalid_args', messageOf(parsed.error)),
          };
        }
        const key = deps.cursorKey;
        const issue = key ? (lastId: string) => signCursor(key, binding, lastId) : null;
        try {
          const rows = await tool.run(ctx, parsed.data);
          const paged = pageOf(rows as Array<{ id?: unknown }>, cursorPage.after, issue);
          await auditRead(actor, tool.name, rows.length, paged.rows, paged.page);
          results.push({ tool: tool.name, raw: paged.rows, page: paged.page });
        } catch (error) {
          if (!isRefusal(error)) {
            throw error;
          }
          const message = isHttpError(error) ? ASSISTANT_FORBIDDEN_MESSAGE : messageOf(error);
          const reason = isHttpError(error) ? 'forbidden' : 'tool_error';

          return { kind: 'refused', message: await refuseRequest(actor, text, tool.name, reason, message) };
        }
      }

      const write = writes[0];
      if (write) {
        const tool = write.tool as WriteTool;
        const parsed = tool.args.safeParse(write.call.args);
        if (!parsed.success) {
          return {
            kind: 'refused',
            message: await refuseRequest(actor, text, tool.name, 'invalid_args', messageOf(parsed.error)),
          };
        }
        if (!tool.permitted(actor)) {
          return {
            kind: 'refused',
            message: await refuseRequest(actor, text, tool.name, 'forbidden', ASSISTANT_FORBIDDEN_MESSAGE),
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

          return { kind: 'refused', message: await refuseRequest(actor, text, tool.name, reason, message) };
        }
        const at = now();
        const draft: DraftRecord = {
          id: newId(),
          orgId: actor.orgId,
          userId: actor.userId,
          requestText: text,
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
        const second = await deps.model.respond(buildModelRequest({ request: text, results }));
        reply = second.text;
      }

      return { kind: 'answer', text: reply, results: shown };
    },

    async confirm(actor, draftId, edit) {
      const draft = await deps.drafts.find(caller(actor), draftId);
      if (!draft) {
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
          const prepared = await tool.prepare(toolContext(actor), merged.data);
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
        result = await tool.run(toolContext(actor), finalArgs);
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
}
