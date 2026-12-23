import { describe, expect, it } from 'vitest';
import { SYSTEM_INSTRUCTIONS } from '../requestBuilder';
import { ask, turnOn, world } from './fixtures';

const readsFor = async (request: string) => {
  const w = world();
  await turnOn(w);
  const outcome = await w.assistant.ask(w.actorFor('admin'), request);

  return outcome.kind === 'answer' ? outcome.results.map(result => result.tool) : outcome.kind;
};

describe('a question about classes', () => {
  it('reads classes even when the model only asked for sessions, or for nothing', async () => {
    expect(await readsFor(ask('sessions.list', {}, 'Summarise the classes this week'))).toEqual([
      'sessions.list',
      'classes.list',
    ]);
    expect(await readsFor('Which classes have no instructor?')).toContain('classes.list');
  });

  it('adds no read to a request to create, or to a question about something else', async () => {
    expect(await readsFor('Create a session with classes')).not.toContain('classes.list');
    expect(await readsFor(ask('sessions.list', {}, 'List the sessions'))).toEqual(['sessions.list']);
  });

  it('leaves a reply alone when the message only mentions classes', async () => {
    expect(await readsFor('Watercolor 1 to 3, ages 4-6, no classes in each yet')).toEqual([]);
  });

  it('keeps what the model first said when it words nothing from the results', async () => {
    const w = world({
      respond: async request =>
        request.results.length > 0
          ? { text: '  ', calls: [] }
          : { text: 'Here is what I looked at.', calls: [{ tool: 'sessions.list', args: {} }] },
    });
    await turnOn(w);

    expect(await w.assistant.ask(w.actorFor('admin'), 'List the sessions')).toMatchObject({
      kind: 'answer',
      text: 'Here is what I looked at.',
    });
  });

  it('asks the model to answer briefly, in the subset the panel renders', () => {
    expect(SYSTEM_INSTRUCTIONS).toContain('Answer briefly');
    expect(SYSTEM_INSTRUCTIONS).toContain('14 Dec – 28 Feb');
  });
});
