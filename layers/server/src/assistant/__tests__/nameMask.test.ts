import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { createCampAssistant } from '../AssistantService';
import { createGatewayModel } from '../gatewayModel';
import { createNameMask } from '../nameMask';
import { turnOn, world } from './fixtures';

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

const NAMES = ['Zoë Okonkwo', "Liam O'Brien", 'Anne-Marie Dubois', 'Willow Park'];

describe('name mask', () => {
  it('masks names whatever their case, accents, possessive or parts, and restores them', () => {
    const mask = createNameMask(NAMES);
    const text = "ZOE and okonkwo, Zoë's mum, O’Brien, marie and Anne-Marie; not Zoey.";
    const sent = mask.mask(text);

    expect(sent).not.toMatch(/zoe\b|zoë|okonkwo|brien|marie|anne/i);
    expect(sent).toContain("'s mum");
    expect(sent).toContain('not Zoey');
    expect(mask.restore(sent)).toBe(text);
  });
});

describe('what leaves for the model', () => {
  it('holds no known name in the question or the read results, and the server uses the real ones', async () => {
    const w = world();
    await turnOn(w);
    const admin = w.actorFor('admin');
    w.knownNames.push(...NAMES);
    await w.classes.createSession(admin, {
      name: 'Zoe Okonkwo catch-up, ring (02) 9123 4567',
      description: '',
      startsOn: '2027-07-05',
      endsOn: '2027-07-16',
    });
    const replies = [
      [{ type: 'tool-call' as const, toolCallId: '1', toolName: 'sessions__list', input: '{}' }],
      [{ type: 'text' as const, text: 'Found the [person 1] session.' }],
    ];
    const mock = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: replies.shift() ?? [],
        finishReason: { unified: 'stop', raw: undefined },
        usage,
        warnings: [],
      }),
    });
    const assistant = createCampAssistant({
      classes: w.classes,
      kanban: w.kanban,
      model: createGatewayModel(mock),
      drafts: w.store,
      chats: w.chats,
      killSwitch: w.store,
      audit: w.store,
      timezoneOf: () => Promise.resolve('Europe/London'),
      knownNames: () => Promise.resolve(NAMES),
      atomically: (_caller, work) => work(),
    });

    const outcome = await assistant.ask(
      admin,
      "Is Zoë in Liam O'Brien's group with Willow on 2027-07-05 at 09:00? Ring +61 412 345 678 or 0412.345.678.",
    );

    expect(mock.doGenerateCalls).toHaveLength(2);
    const sent = JSON.stringify(mock.doGenerateCalls.map(call => [call.prompt, call.tools]));
    expect(sent).not.toMatch(/zo[eë]\b|okonkwo|liam|brien|willow/i);
    expect(sent).toContain('[person ');
    expect(sent).not.toMatch(/412.?345|9123.?4567/);
    expect(sent).toContain('[phone removed]');
    // What drafting needs is still there, from the question and from the results.
    expect(sent).toContain('on 2027-07-05 at 09:00');
    expect(sent).toContain('2027-07-16');
    expect(outcome).toMatchObject({ kind: 'answer' });
    expect(outcome.kind === 'answer' && outcome.text).not.toContain('[person');
  });

  it('withholds names and phone numbers from the chat history too', async () => {
    const w = world();
    const mock = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: 'text', text: 'ok' }],
        finishReason: { unified: 'stop', raw: undefined },
        usage,
        warnings: [],
      }),
    });
    await turnOn(w);
    const assistant = createCampAssistant({
      classes: w.classes,
      kanban: w.kanban,
      model: createGatewayModel(mock),
      drafts: w.store,
      chats: w.chats,
      killSwitch: w.store,
      audit: w.store,
      timezoneOf: () => Promise.resolve('Europe/London'),
      knownNames: () => Promise.resolve(NAMES),
      atomically: (_caller, work) => work(),
    });
    const admin = w.actorFor('admin');
    const first = await assistant.chats.send(admin, null, 'Willow can be rung on +61 412 345 678');
    await assistant.chats.send(admin, first.chatId, 'and Liam?');

    const sent = JSON.stringify(mock.doGenerateCalls[1]?.prompt);
    expect(sent).not.toMatch(/willow|liam|412.?345/i);
    expect(sent).toContain('[phone removed]');
    expect(sent).toContain('"role":"assistant"');
  });

  it('puts real names back into a drafted session, so a room that shares one still resolves', async () => {
    const w = world();
    await turnOn(w);
    w.knownNames.push('Willow Park');
    const admin = w.actorFor('admin');
    const outcome = await w.assistant.ask(
      admin,
      'x\n```json\n{"tool":"session.propose","args":{"name":"Art","classes":[{"name":"Paint","room":"Willow"}]}}\n```',
    );

    expect(w.model.requests[0]?.request).not.toContain('Willow');
    expect(outcome.kind === 'plan' && outcome.plan.input.classes[0]?.room).toBe('Willow');
  });
});
