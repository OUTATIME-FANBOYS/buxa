'use client';

import { useId } from 'react';

/*
 * The Ask Buxa mark: an outline tent with a four-pointed spark, drawn in currentColor like every other icon. At rest it is still.
 * While something carries data-assistant-busy it comes alive (styles/components/ask-buxa-icon.css). From 28px there is room for an
 * aura, a ring around the peak, two more sparks and rising particles; below that they would be smaller than a pixel. Decorative:
 * the words beside it name it.
 */

const TENT =
  'M11.5 26.5H6.2C5.8 26.5 5.5 26.2 5.7 25.8L14.8 10.4C15.3 9.6 16.7 9.6 17.2 10.4L26.3 25.8C26.5 26.2 26.2 26.5 25.8 26.5H20.5L16.9 20.2C16.5 19.5 15.5 19.5 15.1 20.2Z';

const DETAIL_FROM = 28;

/** A four-pointed spark of radius `r` around a point. */
function spark(x: number, y: number, r: number): string {
  const w = r / 4;

  return [
    `M${x} ${y - r}`,
    `C${x} ${y - w} ${x + w} ${y} ${x + r} ${y}`,
    `C${x + w} ${y} ${x} ${y + w} ${x} ${y + r}`,
    `C${x} ${y + w} ${x - w} ${y} ${x - r} ${y}`,
    `C${x - w} ${y} ${x} ${y - w} ${x} ${y - r}Z`,
  ].join('');
}

/* Small sizes crop to the drawing, so the tent fills the box and the stroke matches the 1.75 of the 24-unit icons beside it. */
const SMALL = { viewBox: '4 2.5 26 26', stroke: 1.9, spark: spark(24.5, 8, 5) };
const LARGE = { viewBox: '0 0 32 32', stroke: 1.5, spark: spark(23.5, 6, 3.4) };

const PARTICLES = [
  [21.2, 9.8],
  [11.2, 8.9],
  [24.4, 11.4],
  [7.6, 11.8],
];

export function AskBuxaIcon({ size = 16, className }: { size?: number | string; className?: string }) {
  const glow = `ask-buxa-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const detailed = Number(size) >= DETAIL_FROM;
  const drawing = detailed ? LARGE : SMALL;

  return (
    <svg
      className={`ask-buxa-icon ${className ?? ''}`}
      width={size}
      height={size}
      viewBox={drawing.viewBox}
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {detailed && (
        <g className="ask-buxa-ai">
          <defs>
            <radialGradient id={glow}>
              <stop offset="0" stopColor="currentColor" stopOpacity="0.32" />
              <stop offset="1" stopColor="currentColor" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle className="ask-buxa-aura" cx="16" cy="13" r="13" fill={`url(#${glow})`} />
          <ellipse
            className="ask-buxa-orbit"
            cx="16"
            cy="6.5"
            rx="7.6"
            ry="2.2"
            stroke="currentColor"
            strokeWidth="0.6"
            strokeDasharray="1.1 1.6"
            strokeLinecap="round"
            opacity="0.7"
          />
          <path className="ask-buxa-spark ask-buxa-spark--2" d={spark(9.4, 5.8, 1.4)} fill="currentColor" />
          <path className="ask-buxa-spark ask-buxa-spark--3" d={spark(16, 2.6, 1.5)} fill="currentColor" />
          {PARTICLES.map(([x, y], i) => (
            <circle
              key={i}
              className={`ask-buxa-particle ask-buxa-particle--${i + 1}`}
              cx={x}
              cy={y}
              r="0.45"
              fill="currentColor"
            />
          ))}
        </g>
      )}
      <path
        className="ask-buxa-tent"
        d={TENT}
        stroke="currentColor"
        strokeWidth={drawing.stroke}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path className="ask-buxa-spark ask-buxa-spark--1" d={drawing.spark} fill="currentColor" />
    </svg>
  );
}
