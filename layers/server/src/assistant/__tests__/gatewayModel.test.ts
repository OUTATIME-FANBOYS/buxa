import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { createGatewayModel } from '../gatewayModel';
import { buildModelRequest } from '../requestBuilder';

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

describe('gateway model (no real calls)', () => {
  it('offers tools under safe names and maps a call back to the tool', async () => {
    const mock = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: 'tool-call', toolCallId: '1', toolName: 'session__propose', input: '{"classes":[{}]}' }],
        finishReason: { unified: 'tool-calls', raw: undefined },
        usage,
        warnings: [],
      }),
    });
    const turn = await createGatewayModel(mock).respond(
      buildModelRequest({ request: 'make a session', offered: { propose: true } }),
    );

    expect(turn.calls).toEqual([{ tool: 'session.propose', args: { classes: [{}] } }]);
    const sent = mock.doGenerateCalls[0];
    const names = sent?.tools?.map(t => t.name) ?? [];
    expect(names).toContain('session__propose');
    expect(names.every(name => /^[A-Za-z0-9_-]{1,64}$/.test(name))).toBe(true);
    expect(JSON.stringify(sent?.prompt)).toContain('make a session');
  });

  it('gives no tools when wording an answer from results', async () => {
    const mock = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: 'text', text: 'One session.' }],
        finishReason: { unified: 'stop', raw: undefined },
        usage,
        warnings: [],
      }),
    });
    const request = buildModelRequest({
      request: 'list sessions',
      results: [{ tool: 'sessions.list', raw: [{ id: 's', name: 'Art', contactEmail: 'a@b.co' }] }],
    });
    const turn = await createGatewayModel(mock).respond(request);

    expect(turn).toEqual({ text: 'One session.', calls: [] });
    expect(mock.doGenerateCalls[0]?.tools).toBeUndefined();
    expect(JSON.stringify(mock.doGenerateCalls[0]?.prompt)).not.toContain('a@b.co');
  });

  it('leaves a blank earlier message out, so one empty reply does not fail the rest of the chat', async () => {
    const mock = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: 'text', text: 'Hello.' }],
        finishReason: { unified: 'stop', raw: undefined },
        usage,
        warnings: [],
      }),
    });
    await createGatewayModel(mock).respond({
      ...buildModelRequest({ request: 'hi' }),
      history: [
        { from: 'you', text: 'Earlier question' },
        { from: 'assistant', text: '  ' },
      ],
    });

    const roles = mock.doGenerateCalls[0]?.prompt.map(message => message.role);
    expect(roles).toEqual(['system', 'user', 'user']);
  });
});
