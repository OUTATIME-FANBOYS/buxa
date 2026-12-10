import { Pill } from '@/components/elements';
import { Icon } from '@/components/atoms';
import type { Tone } from '@buxa/shared';
import { dueInfo, type DueTone } from '@buxa/shared';

// The due date as the shared glass pill, coloured by state: overdue and yesterday red, today and tomorrow orange, a later date
// neutral, a finished task green.
const TONE: Record<DueTone, Tone> = { overdue: 'crit', soon: 'warn', normal: 'neutral', done: 'ok' };

export const DueChip = ({ due, kind }: { due?: string | null; kind: 'open' | 'active' | 'done' }) => {
  const d = dueInfo(due, kind);
  if (!d) {
    return null;
  }

  // Overdue by two days or more: the clock-alert icon and the day count. The full wording is for screen readers only.
  if (d.overdue) {
    return (
      <Pill tone={TONE[d.tone]} dot={false} className="due">
        <Icon name="clock-alert" size={12} />
        {d.shortLabel}
        <span className="sr-only">{d.label}</span>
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
