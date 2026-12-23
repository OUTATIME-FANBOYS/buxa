'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Icon } from '@/components/atoms';
import { Empty, Popover } from '@/components/components';
import { deleteNotifications, markNotificationsRead } from '@/actions/notifications';
import { ROUTES } from '@/config/routes';
import {
  ago,
  groupNotifications,
  NOTIFICATION_ICON,
  NOTIFICATION_LIMIT,
  type NotificationGroup,
  type NotificationItem,
} from '@buxa/shared';

// The panel is left-aligned throughout: the head, each row's title and time. The row's button styles are forced (.button is unlayered CSS).
const HEAD =
  'buxa:flex buxa:justify-between buxa:items-center buxa:[padding:var(--s3)_var(--s4)] buxa:border-b buxa:border-[var(--line)] buxa:sticky buxa:top-0 buxa:bg-[var(--surface)] buxa:text-left';
// A row is as tall as its text, and the text wraps: a button's one-line, fixed-height defaults made the list scroll sideways.
const ITEM =
  'buxa:flex! buxa:gap-[var(--s3)] buxa:items-start buxa:flex-1 buxa:min-w-0 buxa:h-auto! buxa:whitespace-normal! buxa:leading-snug! buxa:rounded-none! buxa:justify-start! buxa:text-left! buxa:[padding:var(--s3)_var(--s4)]! buxa:hover:bg-[var(--hover)]!';
const UNREAD = 'buxa:bg-[color-mix(in_srgb,var(--f-crit)_12%,var(--surface))]!';
const DOT =
  'buxa:w-[26px] buxa:h-[26px] buxa:rounded-full buxa:grid buxa:place-items-center buxa:flex-none buxa:bg-[var(--surface-3)] buxa:text-[var(--text-2)]';

/** One row in the bell's list. The workspace builds its own rows from the board; the server rows come in as data. */
export interface BellRow {
  key: string;
  text: string;
  icon: string;
  /** When it happened (ISO), or null for a reminder with no time. */
  at: string | null;
  unread: boolean;
  onOpen: () => void;
  /** Removes the row. Absent for reminders, which go away when the task does. */
  onDismiss?: () => void;
}

/**
 * The header tools on every page: Help (a glass icon link) and the notifications bell. The same component sits in the camp header
 * and the workspace top bar, so every page shows them the same way. `items` are the signed-in person's notifications from the server
 * (newest first, capped); `attention` and `recent` are the workspace's own rows (task reminders and board notices).
 */
export function HeaderTools({
  items,
  unread,
  attention = [],
  recent = [],
  onMarkAllLocal,
}: {
  items: readonly NotificationItem[];
  unread: number;
  attention?: readonly BellRow[];
  recent?: readonly BellRow[];
  /** Marks the workspace's own rows read (the board's notices). The server rows are marked by the bell itself. */
  onMarkAllLocal?: () => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);

  async function openGroup({ latest, ids }: NotificationGroup) {
    await markNotificationsRead(ids);
    setOpen(false);
    router.push(latest.link);
  }

  async function remove(ids: readonly string[] | null) {
    await deleteNotifications(ids);
    router.refresh();
  }
  const pick = (row: BellRow) => {
    setOpen(false);
    row.onOpen();
  };

  async function markAll() {
    onMarkAllLocal?.();
    await markNotificationsRead(null);
    router.refresh();
  }

  const fromServer: BellRow[] = groupNotifications(items).map(group => ({
    key: group.latest.id,
    text: group.ids.length > 1 ? `${group.latest.title} (${group.ids.length})` : group.latest.title,
    icon: NOTIFICATION_ICON[group.latest.kind],
    at: group.latest.createdAt,
    unread: group.unread,
    onOpen: () => {
      void openGroup(group);
    },
    onDismiss: () => {
      void remove(group.ids);
    },
  }));
  const recentRows = [...recent, ...fromServer]
    .sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))
    .slice(0, NOTIFICATION_LIMIT);
  const count = unread + attention.length + recent.filter(row => row.unread).length;
  const anyUnread = count > 0;
  const nothing = attention.length === 0 && recentRows.length === 0;

  return (
    <>
      <Button iconOnly variant="glass" size="sm" icon="help" href={ROUTES.help} aria-label="Help" title="Help" />
      <Button
        iconOnly
        variant="glass"
        size="sm"
        icon="bell"
        ref={btn}
        className="bell"
        aria-label={`Notifications${anyUnread ? `, ${count > 9 ? '9+' : count} need attention` : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
      >
        {anyUnread && <span className="badge">{count > 9 ? '9+' : count}</span>}
      </Button>
      {open && (
        <Popover
          anchor={btn.current}
          onClose={() => setOpen(false)}
          align="end"
          width={360}
          label="Notifications"
          className="notif buxa:p-0!"
        >
          <div className={`notif-head ${HEAD}`}>
            <strong>Notifications</strong>
            <span className="buxa:flex buxa:gap-[var(--s1)]">
              <Button
                variant="ghost"
                size="sm"
                className="button-reveal"
                icon="trash"
                aria-label="Clear read"
                onClick={() => void remove(null)}
                disabled={!items.some(item => item.readAt !== null)}
              >
                <span className="button-reveal__label">Clear read</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="button-reveal"
                icon="check"
                aria-label="Mark all read"
                onClick={() => void markAll()}
                disabled={!recentRows.some(row => row.unread)}
              >
                <span className="button-reveal__label">Mark all read</span>
              </Button>
            </span>
          </div>
          <div className="notif-list buxa:text-left buxa:overflow-x-hidden">
            {attention.length > 0 && <div className="eyebrow pad">Needs attention</div>}
            {attention.map(row => (
              <BellItem key={row.key} row={row} onPick={pick} />
            ))}
            {recentRows.length > 0 && <div className="eyebrow pad">Recent</div>}
            {recentRows.map(row => (
              <BellItem key={row.key} row={row} onPick={pick} />
            ))}
            {nothing && (
              <Empty
                icon="bell"
                title="You’re all caught up"
                body="Assignments, mentions, deadlines and camp changes will show up here."
              />
            )}
          </div>
        </Popover>
      )}
    </>
  );
}

function BellItem({ row, onPick }: { row: BellRow; onPick: (row: BellRow) => void }) {
  return (
    <div className="buxa:flex buxa:items-center">
      <Button
        variant="ghost"
        className={`notif-item ${ITEM} ${row.unread ? `unread ${UNREAD}` : ''}`}
        onClick={() => onPick(row)}
      >
        <span className={`notif-dot ${DOT}`}>
          <Icon name={row.icon} size={14} />
        </span>
        <span className="notif-text buxa:min-w-0">
          <span>{row.text}</span>
          {row.at && <span className="muted small block">{ago(row.at)}</span>}
        </span>
      </Button>
      {row.onDismiss && (
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          icon="x"
          className="buxa:mr-[var(--s2)]"
          aria-label={`Dismiss ${row.text}`}
          onClick={row.onDismiss}
        />
      )}
    </div>
  );
}
