'use client';

import { useId } from 'react';
import { WandSparkles } from 'lucide-react';
import { BRAND_MARK_PATHS } from '@buxa/shared/brand/mark';

/*
 * The Ask Buxa mark: the Buxa tent and flag, drawn from the brand's own paths, with lucide's wand-sparkles over its right foot.
 * A clear gap is cut around the wand, so both read at 16px on any background. One soft rainbow sweeps the whole mark (tokens
 * --ask-1 to --ask-6); in forced colours it is drawn in currentColor. Decorative: the words beside it name it.
 */

const [TENT, DOOR, POLE, FLAG] = BRAND_MARK_PATHS.map(path => path.d);

/** The drawing is wider than an icon box, so it is painted a little past the box, which keeps the box its asked size. */
const BLEED = 1.2;
const BOX = { x: 5.5, y: 0.5, width: 31, height: 31 };
const WAND = { x: 21, y: 10, size: 15.84 };

export function AskBuxaIcon({ size = 16, className }: { size?: number | string; className?: string }) {
  const id = `ask-buxa-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const paint = `url(#${id})`;
  const side = Number(size) * BLEED;
  const wand = (colour: string, strokeWidth: number) => (
    <WandSparkles x={WAND.x} y={WAND.y} width={WAND.size} height={WAND.size} color={colour} strokeWidth={strokeWidth} />
  );

  return (
    <svg
      className={`ask-buxa-icon ${className ?? ''}`}
      width={side}
      height={side}
      style={{ margin: (Number(size) - side) / 2 }}
      viewBox={`${BOX.x} ${BOX.y} ${BOX.width} ${BOX.height}`}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="7" y1="24" x2="35" y2="10">
          {[1, 2, 3, 4, 5, 6].map(stop => (
            <stop key={stop} offset={(stop - 1) / 5} style={{ stopColor: `var(--ask-${stop})` }} />
          ))}
        </linearGradient>
        {/* What is left of the tent: not its door, and not the wand or the gap around it. */}
        <mask id={`${id}-tent`} maskUnits="userSpaceOnUse" {...BOX}>
          <rect {...BOX} fill="white" />
          {/* Moved down a little, so no hairline is left along the ground. */}
          <path d={DOOR} fill="black" transform="translate(0 0.4)" />
          {wand('black', 6.2)}
        </mask>
        <mask id={`${id}-wand`} maskUnits="userSpaceOnUse" {...BOX}>
          {wand('white', 3.3)}
        </mask>
      </defs>
      <g mask={`url(#${id}-tent)`}>
        <path className="ask-buxa-fill" d={TENT} fill={paint} />
        <path className="ask-buxa-stroke" d={POLE} stroke={paint} strokeWidth={1.8} fill="none" />
        <path className="ask-buxa-fill" d={FLAG} fill={paint} />
      </g>
      <rect className="ask-buxa-fill" {...BOX} fill={paint} mask={`url(#${id}-wand)`} />
    </svg>
  );
}
