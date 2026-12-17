import type { ReactNode } from 'react';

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

// The liquid-glass recipe of the Pill (styles/components/pill.css), in utilities: the tone's tint and ink from the `.tone-*` classes,
// a blur and saturation behind the glass, and the top highlight. Opt-in, so other tags keep the flat chip.
const GLASS_TONE_CLASS: Record<TagTone, string> = {
  neutral: 'tone-neutral',
  accent: 'tone-brand',
  success: 'tone-ok',
  warning: 'tone-warn',
  danger: 'tone-crit',
  info: 'tone-info',
};
const GLASS_CHIP =
  'buxa:bg-[var(--tone-soft)] buxa:text-[var(--tone-ink)] buxa:backdrop-blur-[12px] buxa:backdrop-saturate-[160%] buxa:shadow-[inset_0_1px_0_var(--glass-highlight)]';

/** A status tag: a rounded label with a coloured dot. The tone picks the colour; the children are the text. `glass` gives the Pill's liquid-glass chip. */
export function Tag({
  tone = 'neutral',
  dot = true,
  glass = false,
  children,
}: {
  tone?: TagTone;
  dot?: boolean;
  glass?: boolean;
  children: ReactNode;
}) {
  const chip = glass ? `${GLASS_TONE_CLASS[tone]} ${GLASS_CHIP}` : TAG_TONE[tone].chip;
  const dotClass = glass ? 'buxa:bg-[var(--tone-f)]' : TAG_TONE[tone].dot;

  return (
    <span
      className={`buxa:inline-flex buxa:items-center buxa:gap-1.5 buxa:h-5 buxa:px-2 buxa:rounded-full buxa:text-[length:var(--fs-s)] buxa:font-semibold buxa:leading-[18px] buxa:whitespace-nowrap ${chip}`}
    >
      {dot && <i aria-hidden="true" className={`buxa:block buxa:size-1.5 buxa:rounded-full ${dotClass}`} />}
      {children}
    </span>
  );
}
