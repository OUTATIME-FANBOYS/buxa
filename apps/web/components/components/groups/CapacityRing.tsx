/**
 * How full a group is, as a ring: the arc covers `filled` of `total` places. Pure display: it holds no state and has no text of its
 * own, so the number it stands for must be written next to it. Empty groups show the track only. Used by every group column and by
 * the auto-place preview, so a group looks the same wherever it appears.
 */
export function CapacityRing({
  filled,
  total,
  label,
  size = 36,
}: {
  filled: number;
  total: number;
  /** Read by screen readers, for example "5 of 10 places filled". */
  label: string;
  size?: number;
}) {
  const stroke = 4;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const fraction = total > 0 ? Math.min(Math.max(filled / total, 0), 1) : 0;

  return (
    <svg
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className="capacity-ring"
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        className="capacity-ring__track"
        strokeWidth={stroke}
        fill="none"
      />
      {fraction > 0 && (
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          className="capacity-ring__arc"
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - fraction)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      )}
    </svg>
  );
}
