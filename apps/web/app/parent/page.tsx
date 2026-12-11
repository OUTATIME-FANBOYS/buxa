import type { Metadata } from 'next';
import Link from 'next/link';
import { getRuntime } from '@buxa/server/shared/runtime';
import { requireSession } from '@buxa/server/shared/session/index';
import { guardedCamps, guardedChildren } from '@buxa/server/guardian/guardianPortal';
import { PageHeader } from '@/components/components/shared/PageHeader';
import { Pill } from '@/components/elements';

export const metadata: Metadata = { title: 'Your children' };

/**
 * The parent's home: the children in the households where this login is a guardian, read-only. A login with no guardian link sees
 * the empty state, not an error, because row-level security returns no children for it.
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ camp?: string }> }) {
  const session = await requireSession();
  const pool = getRuntime().pool;
  const camps = await guardedCamps(pool, session.user.id);
  const { camp } = await searchParams;
  const selected = camps.find(c => c.orgId === camp) ?? camps[0] ?? null;
  const children = selected ? await guardedChildren(pool, session.user.id, selected.orgId) : [];

  return (
    <main className="parent-page">
      <PageHeader title="Your children" subtitle={selected ? selected.name : 'Your family at camp'} />

      {selected === null ? (
        <section className="panel" aria-live="polite">
          <h2>No children linked yet</h2>
          <p className="muted">Ask the camp for a parent link. Once it is linked, your children appear here.</p>
        </section>
      ) : children.length === 0 ? (
        <section className="panel" aria-live="polite">
          <h2>No children in this camp yet</h2>
          <p className="muted">The camp has not added a child to your household for {selected.name}.</p>
        </section>
      ) : (
        <ul className="parent-list" aria-label="Your children">
          {children.map(child => (
            <li key={child.id}>
              <Link className="panel parent-card" href={`/parent/children/${child.id}?camp=${selected.orgId}`}>
                <span className="parent-card-name">{`${child.givenName} ${child.familyName}`}</span>
                <Pill tone="neutral">Child</Pill>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
