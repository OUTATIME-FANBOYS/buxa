import { Pill } from '@/components/elements';
import { CapacityRing } from './CapacityRing';

/**
 * One group in a placement preview: how full it is now and after the placement ("5 → 8 of 10"), the first few names going in, and
 * whether it still fits. Used by the auto-place preview; any dialog that shows a group's before and after can reuse it.
 */
export function PlanGroupCard({
  name,
  before,
  after,
  capacity,
  names,
}: {
  name: string;
  before: number;
  after: number;
  capacity: number;
  /** The people going in. Up to three are named; the rest are counted. */
  names: readonly string[];
}) {
  const fits = after <= capacity;
  const named = names.slice(0, 3);
  const rest = names.length - named.length;

  return (
    <div className="plan-group-card">
      <CapacityRing
        filled={after}
        total={capacity}
        label={`${name}: ${after} of ${capacity} places after placing`}
        size={32}
      />
      <div className="plan-group-card__text">
        <p className="plan-group-card__line">
          <strong>{name}</strong> {before} → {after} of {capacity}
        </p>
        <p className="plan-group-card__names muted">
          +{names.length}: {named.join(', ')}
          {rest > 0 ? ` and ${rest} more` : ''}
        </p>
      </div>
      <Pill tone={fits ? 'ok' : 'crit'}>{fits ? 'Fits' : 'Over'}</Pill>
    </div>
  );
}
