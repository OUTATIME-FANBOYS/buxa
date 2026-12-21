import Link from 'next/link';
import type { ClockFormat } from '@buxa/contracts';
import { formatCampTime } from '@buxa/shared';
import type { ParentChild, ParentClass, ParentWeekDay } from '@buxa/shared/home/homeData';
import { Button } from '@/components/atoms';
import { Pill } from '@/components/elements';
import { BadgeCard } from '@/components/components/people/badge';

/** The greeting for a camp-local hour (0-23). */
export function greetingFor(hour: number): string {
  if (hour < 12) {
    return 'Good morning';
  }

  return hour < 18 ? 'Good afternoon' : 'Good evening';
}

/** "9:00–10:30" or "09:00–10:30" in the class's camp zone. The en dash is the range mark. */
export function classTimeRange(c: ParentClass, clock: ClockFormat): string {
  return `${formatCampTime(c.startsAt, c.timeZone, clock)}–${formatCampTime(c.endsAt, c.timeZone, clock)}`;
}

/** "Mon 11 Jan", in the class's camp zone. */
export function classDayLabel(c: ParentClass): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: c.timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date(c.startsAt));
}

/** The weekday and day number of a camp-local `YYYY-MM-DD`. The day is already camp time, so it is read as a calendar date (UTC). */
export function weekDayParts(day: string): { weekday: string; dayNumber: string } {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));

  return {
    weekday: new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short' }).format(date),
    dayNumber: String(d),
  };
}

function initialsOf(child: ParentChild): string {
  return `${child.givenName.trim().charAt(0)}${child.familyName.trim().charAt(0)}`.toUpperCase();
}

function childHref(child: ParentChild): string {
  return `/parent/children/${child.id}?camp=${encodeURIComponent(child.campId)}`;
}

function ChildCard({ child, clock }: { child: ParentChild; clock: ClockFormat }) {
  const name = `${child.givenName} ${child.familyName}`;
  const next = child.nextClass;

  return (
    <article className="panel parent-child" aria-labelledby={`child-${child.id}`}>
      <header className="parent-child-head">
        <span className="parent-avatar parent-avatar-sm" aria-hidden="true">
          {initialsOf(child)}
        </span>
        <div className="parent-child-id">
          <h2 id={`child-${child.id}`} className="parent-child-name">
            {name}
          </h2>
          <p className="parent-child-meta muted">
            {`Age ${child.age}`}
            {child.checkedInAt ? (
              <Pill tone="ok" size="sm">
                {`Checked in ${formatCampTime(child.checkedInAt, child.timeZone, clock)}`}
              </Pill>
            ) : (
              <Pill tone="neutral" size="sm">
                Not arrived yet
              </Pill>
            )}
          </p>
        </div>
      </header>

      <div className="parent-child-next">
        {next ? (
          <>
            <p className="parent-kicker">Next class</p>
            <p className="parent-next-title">{next.className}</p>
            <p className="muted">{`${classDayLabel(next)} · ${classTimeRange(next, clock)} · ${next.location}`}</p>
          </>
        ) : (
          <p className="muted">No upcoming class.</p>
        )}
      </div>

      <div className="parent-child-actions">
        <Button variant="secondary" icon="badge" href={`${childHref(child)}#badge`}>
          Show badge
        </Button>
        <Button variant="ghost" href={childHref(child)} aria-label={`Open ${name}`}>
          Open
        </Button>
      </div>
    </article>
  );
}

function WeekCard({ week, clock }: { week: ParentWeekDay[]; clock: ClockFormat }) {
  return (
    <section className="panel parent-week" aria-labelledby="parent-week-title">
      <header className="parent-section-head">
        <h2 id="parent-week-title" className="parent-section-title">
          This week
        </h2>
        <Link className="parent-link" href="/parent/schedule">
          Full schedule
        </Link>
      </header>

      {week.length === 0 ? (
        <p className="muted">No classes this week.</p>
      ) : (
        week.map(group => {
          const { weekday, dayNumber } = weekDayParts(group.day);

          return (
            <div key={group.day} className="parent-day">
              <p className="parent-day-label" aria-label={`${weekday} ${dayNumber}`}>
                <span className="parent-day-weekday">{weekday}</span>
                <span className="parent-day-number">{dayNumber}</span>
              </p>
              <ul className="parent-week-rows">
                {group.classes.map(c => (
                  <li key={c.id} className="parent-week-row">
                    <div className="parent-week-text">
                      <p className="parent-row-title">{c.className}</p>
                      <p className="muted">{`${classTimeRange(c, clock)} · ${c.location}`}</p>
                    </div>
                    <Pill size="sm" tone="neutral" dot={false}>
                      {c.childName}
                    </Pill>
                  </li>
                ))}
              </ul>
            </div>
          );
        })
      )}
    </section>
  );
}

export interface ParentBadge {
  childName: string;
  campName: string;
  payload: string;
}

/** The check-in badge card. Rendered only when the server gave a badge payload; otherwise the card is removed. */
function BadgeSection({ badge, childId, campId }: { badge: ParentBadge; childId: string; campId: string }) {
  return (
    <section id="badge" className="panel parent-badge" aria-labelledby="parent-badge-title">
      <header className="parent-section-head">
        <h2 id="parent-badge-title" className="parent-section-title">
          Check-in badge
        </h2>
        <Link className="parent-link" href={`/parent/children/${childId}?camp=${encodeURIComponent(campId)}#badge`}>
          Show full screen
        </Link>
      </header>
      <BadgeCard personName={badge.childName} roleLabel="Child" campName={badge.campName} payload={badge.payload} />
      <p className="muted parent-badge-note">Show this at the gate. Add it to your phone from the child&apos;s page.</p>
    </section>
  );
}

export interface ParentHomeProps {
  firstName: string;
  greeting: string;
  kids: ParentChild[];
  week: ParentWeekDay[];
  clock: ClockFormat;
  /** The badge for the first child, or null when it cannot be shown (the card is then removed). */
  badge: (ParentBadge & { childId: string; campId: string }) | null;
}

/**
 * The parent home: a greeting, one card per child, this week's classes, and the check-in badge. There is no tasks card and no
 * to-do card (the to-do slot is left out of the DOM until its data exists), and no messages card until the messages UI exists.
 */
export function ParentHome({ firstName, greeting, kids, week, clock, badge }: ParentHomeProps) {
  return (
    <div className="parent-home">
      <header className="parent-greeting">
        <h1 className="parent-greeting-title">{`${greeting}, ${firstName}`}</h1>
        <p className="muted">Your children this week</p>
      </header>

      <div className="parent-children" aria-label="Your children">
        {kids.map(child => (
          <ChildCard key={child.id} child={child} clock={clock} />
        ))}
      </div>

      <div className="parent-home-columns">
        <WeekCard week={week} clock={clock} />
        {badge ? <BadgeSection badge={badge} childId={badge.childId} campId={badge.campId} /> : null}
      </div>
    </div>
  );
}
