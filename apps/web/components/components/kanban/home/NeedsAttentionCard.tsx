import Link from 'next/link';
import type { AttentionItem, NeedsAttention } from '@buxa/shared/home/homeData';
import { ROUTES } from '@/config/routes';
import { Button } from '@/components/atoms';
import { Pill } from '@/components/elements';
import type { Tone } from '@buxa/shared';

const KIND_LABEL: Record<AttentionItem['kind'], string> = {
  staffing: 'Staffing',
  placement: 'Placement',
  waitlist: 'Waitlist',
  task: 'Task',
};

const KIND_TONE: Record<AttentionItem['kind'], Tone> = {
  staffing: 'neutral',
  placement: 'warn',
  waitlist: 'ok',
  task: 'warn',
};

/**
 * What needs a person's action now, as rows: the category, what it is, and the one action that fixes it. At most five rows, then See
 * all. Renders nothing when there is nothing to do, so the card is removed rather than shown empty.
 */
export function NeedsAttentionCard({ attention }: { attention: NeedsAttention | null }) {
  if (attention === null || attention.total === 0) {
    return null;
  }

  return (
    <section className="panel" aria-labelledby="needs-attention-title">
      <div className="panel-head">
        <h2 id="needs-attention-title">Needs attention</h2>
        <Pill tone="warn" size="sm" dot={false}>
          {attention.total} {attention.total === 1 ? 'item' : 'items'}
        </Pill>
      </div>
      <ul className="plain-list">
        {attention.items.map(item => (
          <li key={item.id} className="home-attention-row">
            <Pill tone={KIND_TONE[item.kind]} size="sm">
              {KIND_LABEL[item.kind]}
            </Pill>
            <div>
              <div>{item.title}</div>
              <div className="muted small">{item.subtitle}</div>
            </div>
            <Button href={item.href} size="sm">
              {item.action}
            </Button>
          </li>
        ))}
      </ul>
      {attention.total > attention.items.length && (
        <Link className="link" href={ROUTES.sessions}>
          See all {attention.total} items
        </Link>
      )}
    </section>
  );
}
