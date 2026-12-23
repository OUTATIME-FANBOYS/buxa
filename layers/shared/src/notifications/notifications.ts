/** The kinds of notification the camp sends. A kind sets the icon; the server decides who receives it (by permission). */
export type NotificationKind = 'registration' | 'schedule' | 'people';

/** A notification as a screen reads it. */
export interface NotificationItem {
  id: string;
  kind: NotificationKind;
  title: string;
  link: string;
  createdAt: string;
  readAt: string | null;
}

/** How many notifications the list shows, newest first. */
export const NOTIFICATION_LIMIT = 50;

/** The icon for each kind, from the Icon set. */
export const NOTIFICATION_ICON: Record<NotificationKind, string> = {
  registration: 'list',
  schedule: 'calendar',
  people: 'users',
};

/** Notifications that say the same thing, shown as one row. `latest` is the newest of them. */
export interface NotificationGroup {
  latest: NotificationItem;
  ids: string[];
  unread: boolean;
}

/**
 * Groups notifications with the same title, from the same day, that are both read or both unread. Keeps the order of the list,
 * which is newest first.
 */
export function groupNotifications(items: readonly NotificationItem[]): NotificationGroup[] {
  const groups = new Map<string, NotificationGroup>();
  for (const item of items) {
    const unread = item.readAt === null;
    const key = `${item.title}|${new Date(item.createdAt).toDateString()}|${unread}`;
    const group = groups.get(key);
    if (group) {
      group.ids.push(item.id);
    } else {
      groups.set(key, { latest: item, ids: [item.id], unread });
    }
  }

  return [...groups.values()];
}
