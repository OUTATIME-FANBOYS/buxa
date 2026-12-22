'use client';

import { useId } from 'react';

/*
 * The Ask Buxa mark: the camp tent of the brand, with the sparkle of lucide's "sparkles", on the set's 24-unit grid. The pennant
 * is left off, as it would run into the sparkle at 16px. One soft rainbow sweeps the whole mark (tokens --ask-1 to --ask-6); in
 * forced colours it is drawn in currentColor. Decorative: the words beside it, or the button's label, name it.
 */

/** Written in place, not moved with a transform, so it takes its own part of the sweep. */
const SPARKLE =
  'M18 1.6C18.6 4.6 19.6 5.6 22.6 6.2C19.6 6.8 18.6 7.8 18 10.8C17.4 7.8 16.4 6.8 13.4 6.2C16.4 5.6 17.4 4.6 18 1.6Z';

export function AskBuxaIcon({ size = 16, className }: { size?: number | string; className?: string }) {
  const id = `ask-buxa-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const paint = `url(#${id})`;

  return (
    <svg
      className={`ask-buxa-icon ${className ?? ''}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="2" y1="17" x2="22" y2="7">
          {[1, 2, 3, 4, 5, 6].map(stop => (
            <stop key={stop} offset={(stop - 1) / 5} style={{ stopColor: `var(--ask-${stop})` }} />
          ))}
        </linearGradient>
      </defs>
      <path
        className="ask-buxa-tent"
        d="M2.5 20.5 10 8l7.5 12.5ZM7.3 20.5 10 15l2.7 5.5"
        fill="none"
        stroke={paint}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path className="ask-buxa-sparkle" d={SPARKLE} fill={paint} />
    </svg>
  );
}
