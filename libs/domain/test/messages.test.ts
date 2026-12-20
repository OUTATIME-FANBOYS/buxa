import { describe, expect, it } from 'vitest';
import {
  canReadMessage,
  isUnreadMessage,
  messagesForHome,
  messagesVisibleTo,
  type CampMessage,
  type MessageAudience,
  type MessageViewer,
} from '../src';

const CLASS_A = '11111111-1111-4111-8111-111111111111';
const CLASS_B = '22222222-2222-4222-8222-222222222222';

const msg = (id: string, audience: MessageAudience, createdAt = '2026-01-05T09:00:00.000Z'): CampMessage => ({
  id,
  orgId: 'camp-1',
  title: `Title ${id}`,
  body: 'Body',
  audience,
  createdAt,
  authorUserId: 'admin-1',
});

const instructor = { role: 'viewer', instructor: true } as const;
const guardian: MessageViewer = { role: 'viewer', instructor: false, guardian: true };
const plainViewer: MessageViewer = { role: 'viewer', instructor: false, guardian: false };

describe('canReadMessage: who sees which audience', () => {
  const cases: Array<{
    name: string;
    viewer: MessageViewer;
    audience: MessageAudience;
    classIds: string[];
    expected: boolean;
  }> = [
    {
      name: 'instructor sees the instructor role',
      viewer: instructor,
      audience: { kind: 'role', value: 'instructor' },
      classIds: [],
      expected: true,
    },
    {
      name: 'instructor does not see the guardian role',
      viewer: instructor,
      audience: { kind: 'role', value: 'guardian' },
      classIds: [],
      expected: false,
    },
    {
      name: 'guardian sees the guardian role',
      viewer: guardian,
      audience: { kind: 'role', value: 'guardian' },
      classIds: [],
      expected: true,
    },
    {
      name: 'guardian does not see the instructor role',
      viewer: guardian,
      audience: { kind: 'role', value: 'instructor' },
      classIds: [],
      expected: false,
    },
    {
      name: 'instructor sees a class they are assigned to',
      viewer: instructor,
      audience: { kind: 'class', value: CLASS_A },
      classIds: [CLASS_A],
      expected: true,
    },
    {
      name: 'instructor does not see a class they are not assigned to',
      viewer: instructor,
      audience: { kind: 'class', value: CLASS_B },
      classIds: [CLASS_A],
      expected: false,
    },
    {
      name: 'a guardian does not see a class message without an assignment',
      viewer: guardian,
      audience: { kind: 'class', value: CLASS_A },
      classIds: [],
      expected: false,
    },
    {
      name: 'a plain viewer sees no role message',
      viewer: plainViewer,
      audience: { kind: 'role', value: 'instructor' },
      classIds: [],
      expected: false,
    },
    {
      name: 'a plain viewer sees no guardian message',
      viewer: plainViewer,
      audience: { kind: 'role', value: 'guardian' },
      classIds: [],
      expected: false,
    },
    {
      name: 'staff sees every role',
      viewer: { role: 'staff', instructor: false },
      audience: { kind: 'role', value: 'guardian' },
      classIds: [],
      expected: true,
    },
    {
      name: 'staff sees a class they are not assigned to',
      viewer: { role: 'staff', instructor: false },
      audience: { kind: 'class', value: CLASS_B },
      classIds: [],
      expected: true,
    },
    {
      name: 'admin sees every message',
      viewer: { role: 'admin', instructor: false },
      audience: { kind: 'role', value: 'instructor' },
      classIds: [],
      expected: true,
    },
    {
      name: 'owner sees every message',
      viewer: { role: 'owner', instructor: false },
      audience: { kind: 'class', value: CLASS_B },
      classIds: [],
      expected: true,
    },
    {
      name: 'an unknown role is refused',
      viewer: { role: 'nobody' as never, instructor: false },
      audience: { kind: 'role', value: 'guardian' },
      classIds: [],
      expected: false,
    },
  ];

  for (const c of cases) {
    it(c.name, () => {
      expect(canReadMessage(c.viewer, { audience: c.audience }, c.classIds)).toBe(c.expected);
    });
  }
});

describe('messagesVisibleTo', () => {
  const messages = [
    msg('m-instructors', { kind: 'role', value: 'instructor' }),
    msg('m-guardians', { kind: 'role', value: 'guardian' }),
    msg('m-class-a', { kind: 'class', value: CLASS_A }),
    msg('m-class-b', { kind: 'class', value: CLASS_B }),
  ];

  it('gives an instructor their role and their assigned classes, in the order given', () => {
    const ids = messagesVisibleTo(instructor, messages, [CLASS_A]).map(m => m.id);
    expect(ids).toEqual(['m-instructors', 'm-class-a']);
  });

  it('gives a guardian only the guardian role', () => {
    expect(messagesVisibleTo(guardian, messages, []).map(m => m.id)).toEqual(['m-guardians']);
  });

  it('gives a plain viewer nothing, and only their assigned class when they have one', () => {
    expect(messagesVisibleTo(plainViewer, messages, [])).toEqual([]);
    expect(messagesVisibleTo(plainViewer, messages, [CLASS_A]).map(m => m.id)).toEqual(['m-class-a']);
  });

  it('gives an admin all of them', () => {
    expect(messagesVisibleTo({ role: 'admin', instructor: false }, messages, [])).toHaveLength(4);
  });

  it('does not change the list it is given', () => {
    const copy = [...messages];
    messagesVisibleTo(instructor, messages, [CLASS_A]);
    expect(messages).toEqual(copy);
  });
});

describe('messagesForHome and isUnreadMessage', () => {
  const posts = [
    msg('a', { kind: 'role', value: 'guardian' }, '2026-01-01T10:00:00.000Z'),
    msg('c', { kind: 'role', value: 'guardian' }, '2026-01-03T10:00:00.000Z'),
    msg('b', { kind: 'role', value: 'guardian' }, '2026-01-02T10:00:00.000Z'),
    msg('d', { kind: 'role', value: 'guardian' }, '2026-01-04T10:00:00.000Z'),
  ];

  it('shows the newest three, newest first', () => {
    expect(messagesForHome(posts).map(m => m.id)).toEqual(['d', 'c', 'b']);
  });

  it('shows fewer when there are fewer, and none for a limit of zero', () => {
    expect(messagesForHome(posts.slice(0, 2)).map(m => m.id)).toEqual(['c', 'a']);
    expect(messagesForHome(posts, 0)).toEqual([]);
  });

  it('marks everything unread when the viewer has never opened the home', () => {
    expect(isUnreadMessage(posts[0], null)).toBe(true);
  });

  it('marks a message unread only when it is newer than the last visit', () => {
    const lastSeen = '2026-01-02T10:00:00.000Z';
    expect(isUnreadMessage({ createdAt: '2026-01-02T10:00:01.000Z' }, lastSeen)).toBe(true);
    expect(isUnreadMessage({ createdAt: '2026-01-02T10:00:00.000Z' }, lastSeen)).toBe(false);
    expect(isUnreadMessage({ createdAt: '2026-01-01T10:00:00.000Z' }, lastSeen)).toBe(false);
  });
});
