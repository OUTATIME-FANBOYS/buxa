import { Icon, Pill } from '@/components/elements';
import type { Tone } from '@buxa/shared';
import { dueInfo, type DueTone } from '@buxa/shared';

// The due date as the shared glass pill, coloured by state: overdue and yesterday red, today and tomorrow orange, a later date
// neutral, a finished task green.
const TONE: Record<DueTone, Tone> = { overdue: 'crit', soon: 'warn', normal: 'neutral', done: 'ok' };

/** `compact` (the card) shows an overdue date as the icon and its day count; the full words stay as screen-reader text. */
export const DueChip = ({
  due,
  kind,
  compact = false,
}: {
  due?: string;
  kind: 'open' | 'active' | 'done';
  compact?: boolean;
}) => {
  const d = dueInfo(due, kind);
  if (!d) {
    return null;
  }

  // Overdue by two days or more: the clock-alert icon, then the words (or the day count on a card).
  if (d.overdue) {
    return (
      <Pill tone={TONE[d.tone]} dot={false} className="due">
        <Icon name="clock-alert" size={12} />
        {compact ? d.shortLabel : d.label}
        {compact && <span className="sr-only">{d.label}</span>}
      </Pill>
    );
  }

  return (
    <Pill tone={TONE[d.tone]} dot={false} className="due">
      <Icon name={d.tone === 'done' ? 'check' : 'clock'} size={12} />
      {d.label}
    </Pill>
  );
};
