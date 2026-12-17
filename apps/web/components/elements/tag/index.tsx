import type { ReactNode } from 'react';

/** A small pill with a hairline edge in its text colour, used for the "Archived" badges on a task and in its list. */
export const TAG =
  'buxa:inline-flex buxa:items-center buxa:gap-[4px] buxa:text-[length:var(--fs-s)] buxa:font-semibold buxa:text-[var(--text-2)] buxa:bg-[var(--surface-3)] buxa:rounded-full buxa:border buxa:border-current buxa:[padding:1px_6px] buxa:leading-[18px]';

export type TagTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info';

// Every colour is a token from tokens.css, so light and dark themes both apply. Info has no soft token, so it sits on the surface.
const TAG_TONE: Record<TagTone, { chip: string; dot: string }> = {
  neutral: {
    chip: 'buxa:bg-[var(--neutral-soft)] buxa:text-[var(--neutral-ink)]',
    dot: 'buxa:bg-[var(--f-neutral)]',
  },
  accent: {
    chip: 'buxa:bg-[var(--accent-soft)] buxa:text-[var(--accent)]',
    dot: 'buxa:bg-[var(--accent)]',
  },
  success: {
    chip: 'buxa:bg-[var(--ok-soft)] buxa:text-[var(--ok-ink)]',
    dot: 'buxa:bg-[var(--f-ok)]',
  },
  warning: {
    chip: 'buxa:bg-[var(--warn-soft)] buxa:text-[var(--warn-ink)]',
    dot: 'buxa:bg-[var(--f-warn)]',
  },
  danger: {
    chip: 'buxa:bg-[var(--crit-soft)] buxa:text-[var(--crit-ink)]',
    dot: 'buxa:bg-[var(--f-crit)]',
  },
  info: {
    chip: 'buxa:bg-[var(--surface-3)] buxa:text-[var(--text-2)]',
    dot: 'buxa:bg-[var(--f-info)]',
  },
};

/** A status tag: a rounded label with a coloured dot. The tone picks the colour; the children are the text. */
export function Tag({
  tone = 'neutral',
  dot = true,
  children,
}: {
  tone?: TagTone;
  dot?: boolean;
  children: ReactNode;
}) {
  return (
    <span
      className={`buxa:inline-flex buxa:items-center buxa:gap-1.5 buxa:h-5 buxa:px-2 buxa:rounded-full buxa:text-[length:var(--fs-s)] buxa:font-semibold buxa:leading-[18px] buxa:whitespace-nowrap ${TAG_TONE[tone].chip}`}
    >
      {dot && <i aria-hidden="true" className={`buxa:block buxa:size-1.5 buxa:rounded-full ${TAG_TONE[tone].dot}`} />}
      {children}
    </span>
  );
}
