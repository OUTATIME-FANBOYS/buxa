import type { ReactNode } from 'react';
import type { RoleTone, Tone } from '@buxa/shared';

// The tone class (tone-ok, tone-role-owner ...) sets the tone's hue in tokens.css; the glass look and the size are in
// components/pill.css, so every pill shares them.
export function Pill({
  tone = 'neutral',
  children,
  dot = true,
  size = 'md',
  className = '',
}: {
  tone?: Tone | RoleTone;
  children: ReactNode;
  dot?: boolean;
  /** `sm` is the compact 20px tag used beside numbers in summary cards and table cells. */
  size?: 'sm' | 'md';
  /** Extra classes for a screen that places or sizes the pill (the board card's due date). */
  className?: string;
}) {
  const sizeClass = size === 'sm' ? ' pill-sm' : '';

  return (
    <span className={`pill tone-${tone}${sizeClass}${className ? ` ${className}` : ''}`}>
      {dot && <i className="pill-dot" aria-hidden="true" />}
      {children}
    </span>
  );
}
