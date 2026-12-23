import { describe, expect, it } from 'vitest';
import type { Actor } from '@buxa/domain';
import { InMemoryMessageRepository } from '../MessageRepository';
import {
  listMessagesFor,
  markMessagesRead,
  MessageForbiddenError,
  MessageInputError,
  postMessage,
} from '../messageService';

const ORG = '00000000-0000-4000-8000-0000000000a1';
const OTHER_ORG = '00000000-0000-4000-8000-0000000000b2';
const CLASS_A = '11111111-1111-4111-8111-111111111111';
const CLASS_B = '22222222-2222-4222-8222-222222222222';

const actor = (userId: string, role: Actor['role'], extra: Partial<Actor> = {}, orgId = ORG): Actor => ({
  userId,
  orgId,
  role,
  ...extra,
});

const OWNER = actor('owner-1', 'owner');
const ADMIN = actor('admin-1', 'admin');
const STAFF = actor('staff-1', 'staff');
const TEACHER = actor('teacher-1', 'viewer', { instructor: true });
const GUARDIAN = actor('parent-1', 'viewer');
const PLAIN = actor('plain-1', 'viewer');

const newRepo = (clock?: () => Date) => {
  let tick = 0;
  // Each post is a minute later than the last, so the order is clear, unless the test supplies its own clock.
  const now = clock ?? (() => new Date(Date.UTC(2026, 0, 5, 9, tick++)));

  return new InMemoryMessageRepository({
    now,
    viewers: {
      'teacher-1': { guardian: false, classIds: [CLASS_A] },
      'parent-1': { guardian: true, classIds: [] },
    },
  });
};

const message = (overrides: Record<string, unknown> = {}) => ({
  title: 'Bring a hat',
  body: 'Sunscreen and a hat on Thursday.',
  audience: { kind: 'role', value: 'guardian' },
  ...overrides,
});

describe('postMessage', () => {
  it('lets an owner and an admin post, and refuses staff, teachers, parents and plain viewers', async () => {
    const repo = newRepo();
    const deps = { repo, now: () => new Date() };
    await expect(postMessage(deps, OWNER, message())).resolves.toMatchObject({ title: 'Bring a hat' });
    await expect(postMessage(deps, ADMIN, message())).resolves.toBeDefined();
    for (const denied of [STAFF, TEACHER, GUARDIAN, PLAIN]) {
      await expect(postMessage(deps, denied, message())).rejects.toBeInstanceOf(MessageForbiddenError);
    }
    expect(await repo.listMessages(OWNER)).toHaveLength(2);
  });

  it('refuses an archived camp, because posting is a write', async () => {
    const deps = { repo: newRepo(), now: () => new Date() };
    await expect(postMessage(deps, { ...ADMIN, archived: true }, message())).rejects.toBeInstanceOf(
      MessageForbiddenError,
    );
  });

  it('refuses an invalid message with the first problem in words', async () => {
    const deps = { repo: newRepo(), now: () => new Date() };
    await expect(postMessage(deps, ADMIN, message({ body: '<b>hi</b>' }))).rejects.toThrow(MessageInputError);
    await expect(postMessage(deps, ADMIN, message({ title: 'x'.repeat(121) }))).rejects.toThrow(
      'Keep the title under 120 characters',
    );
  });

  it('writes one audit entry with the audience, and never the title or the body', async () => {
    const repo = newRepo();
    const deps = { repo, now: () => new Date() };
    const posted = await postMessage(deps, ADMIN, message({ audience: { kind: 'class', value: CLASS_A } }));
    expect(repo.audit).toEqual([
      {
        orgId: ORG,
        actorUserId: 'admin-1',
        action: 'message.post',
        entity: 'camp_message',
        entityId: posted.id,
        data: { audienceKind: 'class', audienceValue: CLASS_A },
      },
    ]);
    expect(JSON.stringify(repo.audit)).not.toContain('Sunscreen');
    expect(JSON.stringify(repo.audit)).not.toContain('Bring a hat');
  });
});

describe('listMessagesFor', () => {
  it('shows a teacher the instructor and their own class messages, and no other class', async () => {
    const repo = newRepo();
    const deps = { repo, now: () => new Date() };
    await postMessage(deps, ADMIN, message({ title: 'For teachers', audience: { kind: 'role', value: 'instructor' } }));
    await postMessage(deps, ADMIN, message({ title: 'Class A', audience: { kind: 'class', value: CLASS_A } }));
    await postMessage(deps, ADMIN, message({ title: 'Class B', audience: { kind: 'class', value: CLASS_B } }));
    await postMessage(deps, ADMIN, message({ title: 'For parents', audience: { kind: 'role', value: 'guardian' } }));

    const home = await listMessagesFor(deps, TEACHER);
    expect(home.messages.map(m => m.title)).toEqual(['Class A', 'For teachers']);
    expect(home.total).toBe(2);
  });

  it('shows a guardian only guardian messages, and a plain viewer none', async () => {
    const repo = newRepo();
    const deps = { repo, now: () => new Date() };
    await postMessage(deps, ADMIN, message({ title: 'For parents' }));
    await postMessage(deps, ADMIN, message({ title: 'For teachers', audience: { kind: 'role', value: 'instructor' } }));

    expect((await listMessagesFor(deps, GUARDIAN)).messages.map(m => m.title)).toEqual(['For parents']);
    expect(await listMessagesFor(deps, PLAIN)).toEqual({ messages: [], total: 0 });
  });

  it('shows at most three, newest first, and reports the full count', async () => {
    const repo = newRepo();
    const deps = { repo, now: () => new Date() };
    for (const title of ['one', 'two', 'three', 'four']) {
      await postMessage(deps, OWNER, message({ title }));
    }
    const home = await listMessagesFor(deps, OWNER);
    expect(home.messages.map(m => m.title)).toEqual(['four', 'three', 'two']);
    expect(home.total).toBe(4);
  });

  it('never shows another camp’s messages', async () => {
    const repo = newRepo();
    const deps = { repo, now: () => new Date() };
    await postMessage(deps, OWNER, message({ title: 'Ours' }));
    await postMessage(deps, actor('owner-2', 'owner', {}, OTHER_ORG), message({ title: 'Theirs' }));

    const home = await listMessagesFor(deps, OWNER);
    expect(home.messages.map(m => m.title)).toEqual(['Ours']);
  });

  it('marks everything unread before the first visit, and only newer posts after markMessagesRead', async () => {
    let clock = new Date('2026-01-05T10:00:00.000Z');
    const repo = newRepo(() => clock);
    const deps = { repo, now: () => clock };
    await postMessage(deps, ADMIN, message({ title: 'Before' }));

    let home = await listMessagesFor(deps, GUARDIAN);
    expect(home.messages.map(m => [m.title, m.unread])).toEqual([['Before', true]]);

    clock = new Date('2026-01-05T11:00:00.000Z');
    await markMessagesRead(deps, GUARDIAN);
    clock = new Date('2026-01-05T12:00:00.000Z');
    await postMessage(deps, ADMIN, message({ title: 'After' }));

    home = await listMessagesFor(deps, GUARDIAN);
    expect(home.messages.map(m => [m.title, m.unread])).toEqual([
      ['After', true],
      ['Before', false],
    ]);
  });

  it('does not move the read time backwards', async () => {
    const repo = newRepo();
    await repo.markRead(GUARDIAN, '2026-01-05T12:00:00.000Z');
    await repo.markRead(GUARDIAN, '2026-01-05T08:00:00.000Z');
    expect(await repo.lastSeenAt(GUARDIAN)).toBe('2026-01-05T12:00:00.000Z');
  });
});
