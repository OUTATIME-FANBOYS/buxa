import type { Metadata } from 'next';
import Link from 'next/link';
import { getRuntime } from '@buxa/server/shared/runtime';
import { requireSession } from '@buxa/server/shared/session/index';
import { guardedCamps, guardedChildren } from '@buxa/server/guardian/guardianPortal';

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
    <main className="stack">
      <h1>Your children</h1>
      {selected === null ? (
        <p className="muted">No children are linked to this login yet. Ask the camp for a parent link.</p>
      ) : (
        <>
          <p className="muted">{selected.name}</p>
          {children.length === 0 ? <p className="muted">No children are linked to this login yet.</p> : null}
          <ul>
            {children.map(child => (
              <li key={child.id}>
                <Link href={`/parent/children/${child.id}?camp=${selected.orgId}`}>
                  {`${child.givenName} ${child.familyName}`}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}
