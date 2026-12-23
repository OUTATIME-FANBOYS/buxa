import { describe, expect, it } from 'vitest';
import { groupNotifications, type NotificationItem } from './notifications';

const item = (id: string, over: Partial<NotificationItem> = {}): NotificationItem => ({
  id,
  kind: 'schedule',
  title: 'Class added',
  link: '/camp/sessions',
  createdAt: '2026-12-04T12:00:00Z',
  readAt: null,
  ...over,
});

describe('groupNotifications', () => {
  it('puts the same title from the same day in one row, keeping the newest first', () => {
    const groups = groupNotifications([item('a'), item('b', { title: 'Session added' }), item('c')]);
    expect(groups.map(group => [group.latest.id, group.ids])).toEqual([
      ['a', ['a', 'c']],
      ['b', ['b']],
    ]);
  });

  it('keeps different days, and read and unread, apart', () => {
    const groups = groupNotifications([
      item('a'),
      item('b', { readAt: '2026-12-04T13:00:00Z' }),
      item('c', { createdAt: '2026-12-01T12:00:00Z' }),
    ]);
    expect(groups.map(group => group.ids)).toEqual([['a'], ['b'], ['c']]);
  });
});
