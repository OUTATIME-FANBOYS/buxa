/** The stroke colour of the filled arc, from the fill tokens in tokens.css. */
const RING_FILL = {
  accent: 'var(--f-brand)',
  success: 'var(--f-ok)',
  warning: 'var(--f-warn)',
} as const;

export type ProgressRingTone = keyof typeof RING_FILL;

/**
 * A circular progress ring. The arc fills to `value` (0 to 100), the percentage sits in the centre and `label` sits below the ring.
 * `summary` is the screen-reader description; without it the label says the percentage.
 */
export function ProgressRing({
  value,
  label,
  size = 96,
  stroke = 9,
  tone = 'accent',
  summary,
  compact = false,
  showValue = true,
}: {
  value: number;
  /** The words under the ring. Omit it when the card beside the ring already names the figure. */
  label?: string;
  size?: number;
  stroke?: number;
  tone?: ProgressRingTone;
  summary?: string;
  /** A small ring, such as one beside a stat number: the centre value uses the small size, so it fits inside the track. */
  compact?: boolean;
  /** Set false to leave the centre empty, for a small ring whose card already states the figure. */
  showValue?: boolean;
}) {
  const percent = Math.round(Math.min(100, Math.max(0, value)));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;

  return (
    <div className="buxa:inline-flex buxa:flex-col buxa:items-center buxa:gap-2">
      <div
        className="buxa:relative buxa:shrink-0"
        style={{ width: size, height: size }}
        role="img"
        aria-label={summary ?? `${label ?? 'Progress'}: ${percent} percent`}
      >
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--track)" strokeWidth={stroke} />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={RING_FILL[tone]}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${(percent / 100) * c} ${c}`}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        </svg>
        {showValue && (
          <span
            className={`buxa:absolute buxa:inset-0 buxa:grid buxa:place-content-center buxa:font-semibold buxa:tabular-nums buxa:text-[var(--text)] ${compact ? 'buxa:text-[length:var(--fs-s)]' : 'buxa:text-[length:var(--fs-h)]'}`}
          >
            {percent}%
          </span>
        )}
      </div>
      {label && (
        <span className="buxa:text-center buxa:text-[length:var(--fs-s)] buxa:text-[var(--text-3)]">{label}</span>
      )}
    </div>
  );
}
