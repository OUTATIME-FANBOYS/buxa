import type { ModelRequest } from './requestBuilder';

/**
 * The model sits behind this interface (docs/agents/AI-AGENTS.md, principle 7). No provider SDK is used here. A real provider is
 * chosen later and plugs in as another implementation; the tests and the default run use FakeAssistantModel.
 */
export interface ToolCall {
  tool: string;
  args: Record<string, unknown>;
}

export interface ModelTurn {
  text: string;
  calls: ToolCall[];
}

export interface AssistantModel {
  respond(request: ModelRequest): Promise<ModelTurn>;
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const JSON_BLOCK = /```json\s*([\s\S]*?)```/g;

/**
 * A deterministic stand-in. On the first turn it reads only the person's request text (never the results), so text inside camp data
 * cannot make it call a tool. A request can carry an explicit call as a ```json block {"tool": ..., "args": ...}``` for tests and
 * demos. On the second turn it reports how many rows the reads returned.
 */
export class FakeAssistantModel implements AssistantModel {
  respond(request: ModelRequest): Promise<ModelTurn> {
    if (request.results.length > 0) {
      const count = request.results.reduce((sum, result) => sum + result.data.length, 0);

      return Promise.resolve({ text: `Found ${count} item${count === 1 ? '' : 's'}.`, calls: [] });
    }

    return Promise.resolve(this.plan(request.request));
  }

  private plan(text: string): ModelTurn {
    const directives = [...text.matchAll(JSON_BLOCK)];
    if (directives.length > 0) {
      const calls: ToolCall[] = [];
      for (const directive of directives) {
        try {
          const parsed = JSON.parse(directive[1] ?? '') as { tool?: unknown; args?: unknown };
          if (typeof parsed.tool !== 'string') {
            return { text: 'I could not read that request.', calls: [] };
          }
          const args =
            typeof parsed.args === 'object' && parsed.args !== null ? (parsed.args as Record<string, unknown>) : {};
          calls.push({ tool: parsed.tool, args });
        } catch {
          return { text: 'I could not read that request.', calls: [] };
        }
      }

      return { text: '', calls };
    }

    const lower = text.toLowerCase();
    if (/\btasks?\b/.test(lower) && UUID.test(text) && /\b(show|get|open)\b/.test(lower)) {
      return { text: '', calls: [{ tool: 'tasks.get', args: { taskId: UUID.exec(text)?.[0] } }] };
    }
    if (/\btasks\b/.test(lower) && /\b(list|show|what|which)\b/.test(lower)) {
      return { text: '', calls: [{ tool: 'tasks.list', args: {} }] };
    }
    if (/\bclasses\b/.test(lower) && /\b(list|show|what|which)\b/.test(lower)) {
      return { text: '', calls: [{ tool: 'classes.list', args: {} }] };
    }
    if (/\bsessions\b/.test(lower) && /\b(list|show|what|which)\b/.test(lower)) {
      return { text: '', calls: [{ tool: 'sessions.list', args: {} }] };
    }

    return {
      text: 'I can list sessions, classes and tasks, and draft changes such as creating a class. Each change waits for your confirmation.',
      calls: [],
    };
  }
}
