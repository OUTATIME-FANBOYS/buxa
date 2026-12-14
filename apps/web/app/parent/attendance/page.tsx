import type { Metadata } from 'next';
import { PageHeader } from '@/components/components/shared/PageHeader';
import { getRuntime } from '@buxa/server/shared/runtime';
import { requireSession } from '@buxa/server/shared/session/index';
import { childCheckIns, guardedCamps, guardedChildren } from '@buxa/server/guardian/guardianPortal';
import { guardianTimeFormatter } from '../clock';

export const metadata: Metadata = { title: 'Attendance' };

/** Each of the guardian's children with their recent check-ins at camp, newest first. Read only. */
export default async function Page({ searchParams }: { searchParams: Promise<{ camp?: string }> }) {
  const session = await requireSession();
  const pool = getRuntime().pool;
  const camps = await guardedCamps(pool, session.user.id);
  const { camp } = await searchParams;
  const selected = camps.find(c => c.orgId === camp) ?? camps[0] ?? null;
  const format = guardianTimeFormatter(selected?.timezone ?? 'UTC', session.user.clockFormat ?? '24h');

  const records =
    selected === null
      ? []
      : await Promise.all(
          (await guardedChildren(pool, session.user.id, selected.orgId)).map(async child => ({
            child,
            checkIns: await childCheckIns(pool, session.user.id, selected.orgId, child.id),
          })),
        );

  return (
    <div className="parent-page">
      <PageHeader title="Attendance" subtitle={selected ? selected.name : undefined} />

      {selected === null ? (
        <section className="panel">
          <h2>No children linked yet</h2>
          <p className="muted">
            Ask the camp for a parent link. Once it is linked, check-ins for your children appear here.
          </p>
        </section>
      ) : records.length === 0 ? (
        <section className="panel">
          <h2>No children in this camp yet</h2>
        </section>
      ) : (
        records.map(({ child, checkIns }) => (
          <section key={child.id} className="panel" aria-labelledby={`attendance-${child.id}`}>
            <h2 id={`attendance-${child.id}`}>{`${child.givenName} ${child.familyName}`}</h2>
            {checkIns.length === 0 ? <p className="muted">No check-ins yet.</p> : null}
            <ul className="parent-rows">
              {checkIns.map(c => (
                <li key={c.checkedInAt}>
                  <span>{`In ${format(c.checkedInAt)}`}</span>
                  <span className="muted">{c.checkedOutAt ? `Out ${format(c.checkedOutAt)}` : 'Still at camp'}</span>
                  <span className="muted">{c.method}</span>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
