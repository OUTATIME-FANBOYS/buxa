import type { Metadata } from 'next';
import Link from 'next/link';
import { Button } from '@/components/atoms';
import { PageHeader, Pill } from '@/components/components';
import { getRuntime } from '@buxa/server/shared/runtime';
import { requireSession } from '@buxa/server/shared/session/index';
import {
  childSchedule,
  guardedCamps,
  guardedChildren,
  type ChildSession,
  type GuardedChild,
} from '@buxa/server/guardian/guardianPortal';
import { campZoneLabel } from '../clock';
import { dayLabel, groupByWeek, nextUp, timeRange, weekLabel, type FeedSession } from '../parentView';

export const metadata: Metadata = { title: 'Schedule' };

interface ScheduleSearch {
  camp?: string;
  child?: string;
  past?: string;
}

/** A link to this page with the camp, the child filter and the past toggle set. */
function scheduleHref(campId: string, childId: string, showPast: boolean): string {
  const params = new URLSearchParams({ camp: campId, child: childId });
  if (showPast) {
    params.set('past', '1');
  }

  return `/parent/schedule?${params.toString()}`;
}

/**
 * The sessions of the guardian's children in one camp, soonest first, grouped by camp-local week. Times are in the camp's zone.
 * Past sessions are hidden until the guardian asks for them. Read only.
 */
export default async function Page({ searchParams }: { searchParams: Promise<ScheduleSearch> }) {
  const session = await requireSession();
  const pool = getRuntime().pool;
  const camps = await guardedCamps(pool, session.user.id);
  const { camp, child: childParam, past } = await searchParams;
  const selected = camps.find(c => c.orgId === camp) ?? camps[0] ?? null;
  const clock = session.user.clockFormat ?? '24h';

  if (selected === null) {
    return (
      <div className="parent-page">
        <PageHeader title="Schedule" />
        <section className="panel">
          <h2>No children linked yet</h2>
          <p className="muted">
            Ask the camp for a parent link. Once it is linked, your children's schedule appears here.
          </p>
        </section>
      </div>
    );
  }

  const children = await guardedChildren(pool, session.user.id, selected.orgId);
  const focus: GuardedChild | null = children.find(c => c.id === childParam) ?? null;
  const showPast = past === '1';
  const nowMs = Date.now();

  const sessions: FeedSession[] = (
    await Promise.all(
      (focus ? [focus] : children).map(async child =>
        (await childSchedule(pool, session.user.id, selected.orgId, child.id)).map(s => ({ child, session: s })),
      ),
    )
  )
    .flat()
    .sort(
      (a, b) =>
        Date.parse(a.session.startsAt) - Date.parse(b.session.startsAt) ||
        a.child.givenName.localeCompare(b.child.givenName),
    );

  const next = nextUp(
    sessions.map(s => s.session),
    nowMs,
  );
  const nextItem = next ? sessions.find(s => s.session === next) : undefined;
  const visible = showPast ? sessions : sessions.filter(s => Date.parse(s.session.startsAt) >= nowMs);
  const groups = groupByWeek(visible, selected.timezone, s => s.session.startsAt);
  const timeOf = (s: ChildSession) => timeRange(s.startsAt, s.endsAt, selected.timezone, clock);
  const calendarHref = `/parent/schedule/calendar?camp=${encodeURIComponent(selected.orgId)}&child=${focus?.id ?? 'all'}`;

  return (
    <div className="parent-page">
      <PageHeader
        title="Schedule"
        subtitle={`${selected.name} · times shown in camp time (${campZoneLabel(selected.timezone)})`}
        actions={
          <Button variant="secondary" size="header" icon="calendar" href={calendarHref} download>
            {focus ? `Add ${focus.givenName} to calendar` : 'Add all to calendar'}
          </Button>
        }
      />
      <p className="muted parent-note">
        Your phone's calendar shows each session in your own time zone, which may differ from camp time.
      </p>

      <nav aria-label="Filter by child" className="parent-filters">
        <Link
          className="parent-filter"
          href={scheduleHref(selected.orgId, 'all', showPast)}
          aria-current={focus ? undefined : 'page'}
        >
          All children
        </Link>
        {children.map(c => (
          <Link
            key={c.id}
            className="parent-filter"
            href={scheduleHref(selected.orgId, c.id, showPast)}
            aria-current={focus?.id === c.id ? 'page' : undefined}
          >
            {c.givenName}
          </Link>
        ))}
        <Link
          className="parent-filter parent-filter-toggle"
          href={scheduleHref(selected.orgId, focus?.id ?? 'all', !showPast)}
        >
          {showPast ? 'Hide past sessions' : 'Show past sessions'}
        </Link>
      </nav>

      {nextItem ? (
        <section className="panel parent-next" aria-labelledby="next-up">
          <p className="parent-kicker" id="next-up">
            Next up
          </p>
          <p className="parent-next-title">{nextItem.session.className}</p>
          <p className="muted">
            {`${nextItem.child.givenName} · ${dayLabel(nextItem.session.startsAt, selected.timezone)} · ${timeOf(nextItem.session)}`}
            {nextItem.session.location ? ` · ${nextItem.session.location}` : ''}
          </p>
        </section>
      ) : null}

      {groups.length === 0 ? (
        <section className="panel">
          <h2>Nothing scheduled</h2>
          <p className="muted">
            {showPast
              ? 'No sessions for these children yet.'
              : 'No upcoming sessions. Show past sessions to see earlier ones.'}
          </p>
        </section>
      ) : (
        groups.map(group => (
          <section key={group.weekStart} className="panel" aria-labelledby={`week-${group.weekStart}`}>
            <h2 id={`week-${group.weekStart}`}>{weekLabel(group.weekStart)}</h2>
            <ul className="parent-schedule-rows">
              {group.items.map(({ child, session: s }) => (
                <li key={`${child.id}-${s.startsAt}-${s.className}`}>
                  <time className="parent-schedule-day" dateTime={s.startsAt}>
                    {dayLabel(s.startsAt, selected.timezone)}
                  </time>
                  <span>
                    <span className="parent-row-title">{s.className}</span>
                    <span className="muted">{` · ${child.givenName}`}</span>
                  </span>
                  <span className="muted">{s.location ? `${timeOf(s)} · ${s.location}` : timeOf(s)}</span>
                  {Date.parse(s.startsAt) < nowMs ? <Pill tone="neutral">Past</Pill> : null}
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
