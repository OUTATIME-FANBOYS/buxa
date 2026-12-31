import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { isUuid } from '@buxa/domain';
import { guardianTimeFormatter } from '../../clock';
import {
  activeSeasonPass,
  ageOn,
  calendarDate,
  campToday,
  dayLabel,
  emergencyContactState,
  initials,
  nextUp,
  timeRange,
} from '../../parentView';
import { BadgeCard } from '@/components/components/people/badge';
import { Pill } from '@/components/components';
import { getRuntime } from '@buxa/server/shared/runtime';
import { requireSession } from '@buxa/server/shared/session/index';
import { badgeCipher } from '@buxa/server/credentials/badgeCipher';
import {
  childBadgePayload,
  childCheckIns,
  childDetail,
  childMemberships,
  childRegistrations,
  childSchedule,
  guardedCamps,
  guardedChildren,
} from '@buxa/server/guardian/guardianPortal';
import { childWaiver } from '@buxa/server/waivers/waivers';
import { WaiverPanel } from './WaiverPanel';

export const metadata: Metadata = { title: 'Child details' };

/**
 * One child, read-only. The summary strip answers the three questions a parent asks first (the next class, the season pass and the
 * emergency contact). The left column holds the details; the right holds the badge. The badge token is opened only for this child and
 * shown only as the QR of the badge card.
 */
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ personId: string }>;
  searchParams: Promise<{ camp?: string; waiver?: string }>;
}) {
  const { personId } = await params;
  const { camp, waiver: waiverResult } = await searchParams;
  // A malformed id would reach a uuid column and answer 500, so it is not found here.
  if (!isUuid(personId)) {
    notFound();
  }
  const session = await requireSession();
  const pool = getRuntime().pool;
  const camps = await guardedCamps(pool, session.user.id);
  const selected = camps.find(c => c.orgId === camp);
  if (!selected) {
    notFound();
  }

  const child = await childDetail(pool, session.user.id, selected.orgId, personId);
  if (!child) {
    notFound();
  }
  const [memberships, registrations, checkIns, sessions, siblings, waiver] = await Promise.all([
    childMemberships(pool, session.user.id, selected.orgId, personId),
    childRegistrations(pool, session.user.id, selected.orgId, personId),
    childCheckIns(pool, session.user.id, selected.orgId, personId),
    childSchedule(pool, session.user.id, selected.orgId, personId),
    guardedChildren(pool, session.user.id, selected.orgId),
    childWaiver(pool, session.user.id, selected.orgId, personId),
  ]);

  let payload: string | null = null;
  let badgeUnavailable = false;
  try {
    payload = await childBadgePayload(pool, badgeCipher, session.user.id, selected.orgId, personId);
  } catch {
    badgeUnavailable = true;
  }

  const zone = selected.timezone;
  const clock = session.user.clockFormat ?? '24h';
  const today = campToday(zone);
  const nowMs = Date.now();
  const name = `${child.givenName} ${child.familyName}`;
  const format = guardianTimeFormatter(zone, clock);
  const dateTime = (iso: string | null) => (iso ? format(iso) : '');
  const next = nextUp(sessions, nowMs);
  const pass = activeSeasonPass(memberships, today);
  const contact = emergencyContactState(child);

  return (
    <div className="parent-page">
      <nav aria-label="Back">
        <Link className="parent-back" href="/parent">
          ← Your children
        </Link>
      </nav>

      <header className="parent-person">
        <span className="parent-avatar" aria-hidden="true">
          {initials(child.givenName, child.familyName)}
        </span>
        <div className="parent-person-text">
          <h1 className="parent-name">{name}</h1>
          <div className="parent-tags">
            <Pill tone="neutral">{`Age ${ageOn(child.dateOfBirth, today)}`}</Pill>
            <Pill tone="neutral">{selected.name}</Pill>
          </div>
        </div>
      </header>

      {siblings.length > 1 ? (
        <nav aria-label="Switch child" className="parent-filters">
          {siblings.map(s => (
            <Link
              key={s.id}
              className="parent-filter"
              href={`/parent/children/${s.id}?camp=${encodeURIComponent(selected.orgId)}`}
              aria-current={s.id === child.id ? 'page' : undefined}
            >
              {s.givenName}
            </Link>
          ))}
        </nav>
      ) : null}

      <section className="parent-summary" aria-label="Summary">
        <article className="panel parent-stat">
          <h2 className="parent-stat-label">Next class</h2>
          {next ? (
            <>
              <p className="parent-stat-value">{next.className}</p>
              <p className="muted">{`${dayLabel(next.startsAt, zone)} · ${timeRange(next.startsAt, next.endsAt, zone, clock)}`}</p>
            </>
          ) : (
            <p className="muted">No upcoming class.</p>
          )}
        </article>

        <article className="panel parent-stat">
          <h2 className="parent-stat-label">Season pass</h2>
          {pass ? (
            <>
              <p className="parent-stat-value">{pass.plan}</p>
              <p className="muted">{`Until ${calendarDate(pass.endsOn)}`}</p>
            </>
          ) : (
            <p className="muted">No active season pass.</p>
          )}
        </article>

        <article className={`panel parent-stat${contact.kind === 'missing' ? ' parent-stat-warn' : ''}`}>
          <h2 className="parent-stat-label">Emergency contact</h2>
          {contact.kind === 'on-file' ? (
            <>
              <p className="parent-stat-value">{contact.name}</p>
              {contact.detail ? <p className="muted">{contact.detail}</p> : null}
            </>
          ) : (
            <>
              <Pill tone="warn">Action needed</Pill>
              <p className="muted">No emergency contact on file. Ask the camp to add one.</p>
            </>
          )}
        </article>
      </section>

      <div className="parent-columns">
        <div className="parent-main">
          <section className="panel" aria-labelledby="details">
            <h2 id="details">Details</h2>
            <dl className="parent-facts">
              <dt>Date of birth</dt>
              <dd>{calendarDate(child.dateOfBirth)}</dd>
            </dl>
            <h3>Classes</h3>
            {child.classes.length === 0 ? <p className="muted">Not enrolled in a class.</p> : null}
            <ul className="parent-rows">
              {child.classes.map(c => (
                <li key={`${c.name}-${c.location}`}>
                  <span>{c.name}</span>
                  <span className="muted">{c.location}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="panel" aria-labelledby="membership">
            <h2 id="membership">Membership and registration</h2>
            {memberships.length === 0 ? <p className="muted">No membership.</p> : null}
            <ul className="parent-rows">
              {memberships.map(m => (
                <li key={`${m.plan}-${m.startsOn}`}>
                  <span>{m.plan}</span>
                  <span className="muted">{`${calendarDate(m.startsOn)} to ${calendarDate(m.endsOn)}`}</span>
                  {m.revokedAt ? <Pill tone="warn">Revoked</Pill> : <Pill tone="ok">Active</Pill>}
                </li>
              ))}
            </ul>
            {registrations.length === 0 ? <p className="muted">No registration.</p> : null}
            {registrations.map(r => (
              <div key={r.registrationId} className="stack">
                <p>
                  <Pill tone="neutral">{r.status}</Pill>{' '}
                  <span className="muted">{`Submitted ${dateTime(r.submittedAt)}`}</span>
                </p>
                <ul className="parent-rows">
                  {r.files.map((f, i) => (
                    <li key={`${f.name}-${i}`}>
                      <span>{f.name}</span>
                      <Pill tone="neutral">{f.reviewStatus}</Pill>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>

          <WaiverPanel
            waiver={waiver}
            campId={selected.orgId}
            personId={child.id}
            childName={name}
            signedOn={dateTime(waiver.signed?.signedAt ?? null)}
            result={waiverResult}
          />

          <section className="panel" aria-labelledby="attendance">
            <h2 id="attendance">Attendance and check-ins</h2>
            {checkIns.length === 0 ? <p className="muted">No check-ins yet.</p> : null}
            {checkIns.length > 0 ? (
              <p className="muted">{`${checkIns.length} check-in${checkIns.length === 1 ? '' : 's'} recorded.`}</p>
            ) : null}
            <ul className="parent-rows">
              {checkIns.map(c => (
                <li key={c.checkedInAt}>
                  <span>{`${dayLabel(c.checkedInAt, zone)}, in ${dateTime(c.checkedInAt)}${c.checkedOutAt ? `, out ${dateTime(c.checkedOutAt)}` : ''}`}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <aside className="parent-aside" aria-labelledby="badge">
          <section className="panel">
            <h2 id="badge">Badge</h2>
            {badgeUnavailable ? <p className="muted">The badge is not available right now. Ask the camp.</p> : null}
            {!badgeUnavailable && payload === null ? <p className="muted">No active badge. Ask the camp.</p> : null}
            {payload !== null ? (
              <BadgeCard personName={name} roleLabel="Child" campName={selected.name} payload={payload} />
            ) : null}
          </section>
        </aside>
      </div>
    </div>
  );
}
