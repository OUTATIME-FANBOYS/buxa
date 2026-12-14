import type { Metadata } from 'next';
import { PageHeader } from '@/components/components/shared/PageHeader';
import { Pill } from '@/components/elements';
import { getRuntime } from '@buxa/server/shared/runtime';
import { requireSession } from '@buxa/server/shared/session/index';
import { childCheckIns, guardedCamps, guardedChildren } from '@buxa/server/guardian/guardianPortal';
import { formatCampTime } from '@buxa/shared';
import { campZoneLabel } from '../clock';
import { dayLabel } from '../parentView';

export const metadata: Metadata = { title: 'Attendance' };

/**
 * Each of the guardian's children with their check-ins at camp, newest first. Times are in the camp's zone. Read only.
 * A check-in is Present; a child who has not checked out yet shows "Not yet" in the Out column. Late and absent need class-meeting
 * attendance and a grace period the camp has not set up, so the page says so instead of showing them.
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ camp?: string }> }) {
  const session = await requireSession();
  const pool = getRuntime().pool;
  const camps = await guardedCamps(pool, session.user.id);
  const { camp } = await searchParams;
  const selected = camps.find(c => c.orgId === camp) ?? camps[0] ?? null;
  const clock = session.user.clockFormat ?? '24h';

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
      <PageHeader
        title="Attendance"
        subtitle={
          selected ? `${selected.name} · times shown in camp time (${campZoneLabel(selected.timezone)})` : undefined
        }
      />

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
        records.map(({ child, checkIns }) => {
          const zone = selected.timezone;
          const time = (iso: string) => formatCampTime(iso, zone, clock);

          return (
            <section key={child.id} className="panel" aria-labelledby={`attendance-${child.id}`}>
              <h2 id={`attendance-${child.id}`}>{`${child.givenName} ${child.familyName}`}</h2>
              {checkIns.length === 0 ? (
                <p className="muted">No check-ins yet.</p>
              ) : (
                <div className="parent-table-wrap">
                  <table className="parent-table">
                    <caption className="sr-only">{`Check-ins for ${child.givenName}`}</caption>
                    <thead>
                      <tr>
                        <th scope="col">Day</th>
                        <th scope="col">In</th>
                        <th scope="col">Out</th>
                        <th scope="col">Status</th>
                        <th scope="col">Method</th>
                      </tr>
                    </thead>
                    <tbody>
                      {checkIns.map(c => (
                        <tr key={c.checkedInAt}>
                          <td>{dayLabel(c.checkedInAt, zone)}</td>
                          <td>
                            <time dateTime={c.checkedInAt}>{time(c.checkedInAt)}</time>
                          </td>
                          <td>
                            {c.checkedOutAt ? (
                              <time dateTime={c.checkedOutAt}>{time(c.checkedOutAt)}</time>
                            ) : (
                              <span className="muted">Not yet</span>
                            )}
                          </td>
                          <td>
                            <Pill tone="ok">Present</Pill>
                          </td>
                          <td className="muted">{c.method}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="muted parent-note">
                Late and absent are not shown yet: the camp does not record them for check-ins.
              </p>
            </section>
          );
        })
      )}
    </div>
  );
}
