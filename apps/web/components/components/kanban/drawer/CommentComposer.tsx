'use client';

import { useState } from 'react';
import type { Task } from '@buxa/shared';
import { useStore } from '@buxa/middleware/providers/providers';
import { useUi } from '@buxa/middleware/providers/UiProvider';
import { Button } from '@/components/atoms';

/** A comment box with @mention suggestions drawn from the camp's members on the board. A comment is saved on the server; the box clears once it is saved. */
export function CommentComposer({ task, members }: { task: Task; members: { id: string; name: string }[] }) {
  const { actions } = useStore();
  const { toast } = useUi();
  const [comment, setComment] = useState('');
  const mention = /@([\p{L}]*)$/u.exec(comment);
  const suggestions = mention
    ? members.filter(m => m.name.split(' ')[0].toLowerCase().startsWith(mention[1].toLowerCase())).slice(0, 4)
    : [];
  const send = async () => {
    const b = comment.trim();
    if (!b) {
      return;
    }
    if (b.length > 2000) {
      return toast('Comments are limited to 2,000 characters.', { tone: 'error' });
    }
    const saved = await actions.addComment(task, b);
    if (saved.kind === 'saved') {
      setComment('');
    }
  };

  return (
    <div className="composer buxa:grid buxa:gap-[var(--s2)] buxa:relative">
      <textarea
        rows={2}
        value={comment}
        placeholder="Write a comment…  Use @ to mention"
        aria-label="Write a comment"
        onChange={e => setComment(e.target.value)}
        onKeyDown={e => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault();
            void send();
          }
        }}
      />
      {suggestions.length > 0 && (
        <ul
          className="mentions buxa:absolute buxa:bottom-[48px] buxa:left-0 buxa:bg-[var(--surface)] buxa:border buxa:border-[var(--line)] buxa:rounded-[var(--r-2)] buxa:shadow-[var(--shadow)] buxa:[padding:var(--s1)]! buxa:z-[3]"
          role="listbox"
        >
          {suggestions.map(m => (
            <li key={m.id}>
              <Button
                variant="ghost"
                size="sm"
                type="button"
                className="buxa:block! buxa:w-full! buxa:text-left buxa:[padding:6px_var(--s3)]! buxa:rounded-[var(--r-1)]! buxa:hover:bg-[var(--hover)]!"
                onClick={() => setComment(comment.replace(/@[\p{L}]*$/u, '@' + m.name.split(' ')[0] + ' '))}
              >
                {m.name}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="row-end">
        <span className="muted small grow">⌘ Enter to send</span>
        <Button variant="primary" size="sm" icon="message" onClick={() => void send()} disabled={!comment.trim()}>
          Comment
        </Button>
      </div>
    </div>
  );
}
