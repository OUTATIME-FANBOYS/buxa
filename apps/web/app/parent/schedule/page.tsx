import type { Metadata } from 'next';
import { PageHeader } from '@/components/components/shared/PageHeader';
import { getRuntime } from '@buxa/server/shared/runtime';
import { requireSession } from '@buxa/server/shared/session/index';
import { childSchedule, guardedCamps, guardedChildren } from '@buxa/server/guardian/guardianPortal';
import { campZoneLabel, guardianTimeFormatter } from '../clock';

export const metadata: Metadata = { title: 'Schedule' };

/** Each of the guardian's children with the sessions they are enrolled in, soonest first. Read only. */
export default async function Page({ searchParams }: { searchParams: Promise<{ camp?: string }> }) {
  const session = await requireSession();
  const pool = getRuntime().pool;
  const camps = await guardedCamps(pool, session.user.id);
  const { camp } = await searchParams;
  const selected = camps.find(c => c.orgId === camp) ?? camps[0] ?? null;
  const format = guardianTimeFormatter(selected?.timezone ?? 'UTC', session.user.clockFormat ?? '24h');

  const schedules =
    selected === null
      ? []
      : await Promise.all(
          (await guardedChildren(pool, session.user.id, selected.orgId)).map(async child => ({
            child,
            sessions: await childSchedule(pool, session.user.id, selected.orgId, child.id),
          })),
        );

  return (
    <div className="parent-page">
      <PageHeader
        title="Schedule"
        subtitle={
          selected ? `${selected.name} · times shown in camp time (${campZoneLabel(selected.timezone)})` : undefined
        }
      />

      {selected === null ? (
        <section className="panel">
          <h2>No children linked yet</h2>
          <p className="muted">
            Ask the camp for a parent link. Once it is linked, your children's schedule appears here.
          </p>
        </section>
      ) : schedules.length === 0 ? (
        <section className="panel">
          <h2>No children in this camp yet</h2>
        </section>
      ) : (
        schedules.map(({ child, sessions }) => (
          <section key={child.id} className="panel" aria-labelledby={`schedule-${child.id}`}>
            <h2 id={`schedule-${child.id}`}>{`${child.givenName} ${child.familyName}`}</h2>
            {sessions.length === 0 ? <p className="muted">Not enrolled in any session yet.</p> : null}
            <ul className="parent-rows">
              {sessions.map(s => (
                <li key={`${s.className}-${s.startsAt}`}>
                  <span>{s.sessionName ? `${s.className}, ${s.sessionName}` : s.className}</span>
                  <span className="muted">{s.location}</span>
                  <span className="muted">{`${format(s.startsAt)} to ${format(s.endsAt)}`}</span>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
