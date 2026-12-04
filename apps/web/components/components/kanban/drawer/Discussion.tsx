'use client';

import { useState } from 'react';
import type { Task } from '@buxa/shared';
import { useStore } from '@buxa/middleware/providers/providers';
import { Avatar } from '@/components/elements';
import { Button } from '@/components/atoms';
import { ago, fmt } from '@buxa/shared';
import { CommentComposer } from './CommentComposer';

type Named = { name: string } | undefined;
interface DiscussionProps {
  task: Task;
  ro: boolean;
  members: { id: string; name: string }[];
  userById: (id?: string | null) => Named;
}

const mentions = (b: string) =>
  b.split(/(@[\p{L}]+)/gu).map((p, i) =>
    p.startsWith('@') ? (
      <mark
        key={i}
        className="mention buxa:bg-[var(--accent-soft)] buxa:text-[var(--accent-deep)] buxa:rounded-[4px] buxa:[padding:0_3px] buxa:font-semibold"
      >
        {p}
      </mark>
    ) : (
      <span key={i}>{p}</span>
    ),
  );

// A tab: a text button. The chosen tab is a soft background in a small rounded rectangle, with no border or underline. The
// focus ring shows for the keyboard only (focus-visible), so a click leaves no ring (forced: .button is unlayered CSS).
const TAB =
  'buxa:[padding:var(--s1)_var(--s2)]! buxa:font-semibold buxa:rounded-[var(--r-1)]! buxa:border-0! buxa:outline-none! buxa:focus-visible:outline-2! buxa:focus-visible:outline-solid! buxa:focus-visible:outline-[var(--focus)]!';
const TAB_OFF = 'buxa:text-[var(--text-2)]! buxa:bg-transparent!';
const TAB_ON = 'buxa:text-[var(--text)]! buxa:bg-[var(--surface-3)]!';

/** Comments and activity, as two tabs. */
export function Discussion({ task, ro, members, userById }: DiscussionProps) {
  const [tab, setTab] = useState<'comments' | 'activity'>('comments');
  const { s } = useStore();
  // The activity log is kept per board on the server; this task's lines are the history the drawer shows.
  const history = s.activity
    .filter(a => a.taskId === task.id)
    .map(a => ({ id: a.id, at: a.at, actorId: a.actorId, text: a.verb + (a.detail ? ' ' + a.detail : '') }));

  return (
    <section className="section buxa:grid buxa:gap-[var(--s3)]">
      <div className="tabs buxa:flex buxa:gap-[var(--s1)]" role="tablist">
        <Button
          variant="ghost"
          size="sm"
          type="button"
          role="tab"
          aria-selected={tab === 'comments'}
          className={`${TAB} ${tab === 'comments' ? `on ${TAB_ON}` : TAB_OFF}`}
          onClick={() => setTab('comments')}
        >
          Comments <span className="count">{task.comments.length}</span>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          type="button"
          role="tab"
          aria-selected={tab === 'activity'}
          className={`${TAB} ${tab === 'activity' ? `on ${TAB_ON}` : TAB_OFF}`}
          onClick={() => setTab('activity')}
        >
          Activity <span className="count">{history.length}</span>
        </Button>
      </div>
      {tab === 'comments' ? (
        <div role="tabpanel">
          <ul className="thread buxa:grid buxa:gap-[var(--s4)] buxa:[padding:var(--s4)_0]!">
            {task.comments.length === 0 && (
              <li className="muted small buxa:flex buxa:gap-[var(--s3)]">
                No comments yet. Start the conversation, or @mention a teammate.
              </li>
            )}
            {task.comments.map(c => (
              <li key={c.id} className="buxa:flex buxa:gap-[var(--s3)]">
                <Avatar user={userById(c.authorId)} size={28} />
                <div>
                  <div>
                    <strong>{userById(c.authorId)?.name ?? 'Someone'}</strong>{' '}
                    <span className="muted small">{ago(c.at)}</span>
                  </div>
                  <p className="buxa:whitespace-pre-wrap buxa:[overflow-wrap:anywhere]">{mentions(c.body)}</p>
                </div>
              </li>
            ))}
          </ul>
          {!ro && <CommentComposer task={task} members={members} />}
        </div>
      ) : (
        <ul className="history buxa:grid buxa:gap-[var(--s3)] buxa:[padding:var(--s4)_0]!" role="tabpanel">
          {history.map(h => (
            <li key={h.id} className="buxa:flex buxa:gap-[var(--s3)]">
              <span className="dot buxa:w-[7px] buxa:h-[7px] buxa:rounded-full buxa:bg-[var(--line-strong)] buxa:mt-[8px] buxa:flex-none" />
              <span>
                <strong>{userById(h.actorId)?.name ?? 'System'}</strong> {h.text}
                <span className="muted small block">
                  {ago(h.at)}
                  {h.at ? ` · ${fmt(h.at.slice(0, 10))}` : ''}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
