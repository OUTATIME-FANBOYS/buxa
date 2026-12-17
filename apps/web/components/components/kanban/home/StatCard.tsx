import type { ReactNode } from 'react';
import { Pill } from '@/components/elements';
import { Icon } from '@/components/atoms';
import { type Tone } from '@buxa/shared';
import { Sparkline } from '@/components/components/kanban/charts';

interface StatCardProps {
  label: string;
  value: number | string;
  note?: string;
  tone?: Tone;
  icon?: string;
  strong?: boolean;
  /** A short coloured chip at the top right of the card, for example "+3 vs yesterday". Its words carry the meaning, not its colour. */
  change?: { text: string; tone: Tone } | null;
  /** The series behind the number, drawn as a small smooth line on the right. Only given when the app has the data for it. */
  spark?: { values: number[]; ariaLabel: string };
  /** A small visual beside the number, such as a ring. Only given when the card has one. */
  figure?: ReactNode;
}

/** One number in a stats row, in one palette tone. */
export function StatCard({ label, value, note, tone = 'neutral', icon, strong, change, spark, figure }: StatCardProps) {
  return (
    <div className={`stat tone-${tone} ${strong ? 'stat-strong' : ''} ${spark ? 'has-spark' : ''}`}>
      <span className="stat-top">
        <span className="stat-label">{label}</span>
        {change ? (
          <span className="stat-change">
            <Pill tone={change.tone}>{change.text}</Pill>
          </span>
        ) : (
          icon && (
            <span className="stat-icon" aria-hidden="true">
              <Icon name={icon} size={16} />
            </span>
          )
        )}
      </span>
      {figure ? (
        <span className="buxa:flex buxa:items-center buxa:justify-between buxa:gap-3 buxa:pt-2">
          <span className="stat-num">{value}</span>
          {figure}
        </span>
      ) : (
        <span className="stat-num">{value}</span>
      )}
      {spark && (
        <span className="stat-spark">
          <Sparkline values={spark.values} ariaLabel={spark.ariaLabel} tone={tone} />
        </span>
      )}
      {note && <span className="muted small">{note}</span>}
    </div>
  );
}
