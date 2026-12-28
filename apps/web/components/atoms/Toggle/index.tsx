'use client';

/*
 * A switch: a native checkbox with the switch role, so it works with the keyboard and screen readers. `label` names it;
 * `showLabel` also writes it beside the switch.
 */
export function Toggle({
  label,
  name,
  showLabel = false,
  isSelected,
  onChange,
  isDisabled,
  className,
}: {
  label: string;
  /** Sends the switch with its form under this name when it is on. */
  name?: string;
  showLabel?: boolean;
  isSelected: boolean;
  onChange: (isSelected: boolean) => void;
  isDisabled?: boolean;
  className?: string;
}) {
  return (
    <label className={`toggle ${className ?? ''}`.trim()}>
      <span className={showLabel ? 'toggle__label' : 'sr-only'}>{label}</span>
      <input
        type="checkbox"
        name={name}
        role="switch"
        className="toggle__input"
        checked={isSelected}
        disabled={isDisabled}
        onChange={event => onChange(event.target.checked)}
      />
    </label>
  );
}
