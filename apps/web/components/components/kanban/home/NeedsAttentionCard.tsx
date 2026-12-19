import Link from 'next/link';
import type { AttentionItem, NeedsAttention } from '@buxa/shared/home/homeData';
import { ROUTES } from '@/config/routes';
import { Button } from '@/components/atoms';
import { Tag, type TagTone } from '@/components/elements';

const KIND_LABEL: Record<AttentionItem['kind'], string> = {
  staffing: 'Staffing',
  placement: 'Placement',
  waitlist: 'Waitlist',
  task: 'Task',
};

const KIND_TONE: Record<AttentionItem['kind'], TagTone> = {
  staffing: 'danger',
  placement: 'info',
  waitlist: 'success',
  task: 'warning',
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
        <Tag dot={false} glass tone="warning">
          {attention.total} {attention.total === 1 ? 'item' : 'items'}
        </Tag>
      </div>
      <ul className="buxa:m-0 buxa:grid buxa:list-none buxa:p-0">
        {attention.items.map(item => (
          <li
            key={item.id}
            className="buxa:grid buxa:grid-cols-[auto_minmax(0,1fr)_auto] buxa:items-center buxa:gap-4 buxa:border-t buxa:border-[var(--line)] buxa:py-3 first:buxa:border-t-0 first:buxa:pt-0"
          >
            <Tag dot={false} tone={KIND_TONE[item.kind]} glass>
              {KIND_LABEL[item.kind]}
            </Tag>
            <div className="buxa:min-w-0">
              <div className="buxa:font-semibold buxa:text-[var(--text)]">{item.title}</div>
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
