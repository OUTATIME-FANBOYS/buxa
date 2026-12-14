import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { guardianTimeFormatter } from '../../clock';
import { BadgeCard } from '@/components/components/people/badge';
import { PageHeader } from '@/components/components/shared/PageHeader';
import { Pill } from '@/components/elements';
import { getRuntime } from '@buxa/server/shared/runtime';
import { requireSession } from '@buxa/server/shared/session/index';
import { badgeCipher } from '@buxa/server/credentials/badgeCipher';
import {
  childBadgePayload,
  childCheckIns,
  childDetail,
  childMemberships,
  childRegistrations,
  guardedCamps,
} from '@buxa/server/guardian/guardianPortal';

export const metadata: Metadata = { title: 'Child details' };

/**
 * One child, read-only, in the spec's order: details, membership and registration, the badge, then attendance and check-ins. The
 * badge token is opened only for this child and shown only as the QR of the badge card.
 */
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ personId: string }>;
  searchParams: Promise<{ camp?: string }>;
}) {
  const { personId } = await params;
  const { camp } = await searchParams;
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
  const [memberships, registrations, checkIns] = await Promise.all([
    childMemberships(pool, session.user.id, selected.orgId, personId),
    childRegistrations(pool, session.user.id, selected.orgId, personId),
    childCheckIns(pool, session.user.id, selected.orgId, personId),
  ]);

  let payload: string | null = null;
  let badgeUnavailable = false;
  try {
    payload = await childBadgePayload(pool, badgeCipher, session.user.id, selected.orgId, personId);
  } catch {
    badgeUnavailable = true;
  }
  const name = `${child.givenName} ${child.familyName}`;
  const format = guardianTimeFormatter(selected.timezone, session.user.clockFormat ?? '24h');
  const dateTime = (iso: string | null) => (iso ? format(iso) : '');

  return (
    <div className="parent-page">
      <nav aria-label="Back">
        <Link className="parent-back" href="/parent">
          Your children
        </Link>
      </nav>
      <PageHeader title={name} subtitle={selected.name} />

      <section className="panel" aria-labelledby="details">
        <h2 id="details">Details</h2>
        <dl className="parent-facts">
          <dt>Date of birth</dt>
          <dd>{child.dateOfBirth}</dd>
          <dt>Emergency contact</dt>
          <dd>
            {child.emergencyContactName
              ? `${child.emergencyContactName}, ${child.emergencyContactRelationship ?? ''} ${child.emergencyContactPhone ?? ''}`
              : 'None on file'}
          </dd>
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
              <span className="muted">{`${m.startsOn} to ${m.endsOn}`}</span>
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

      <section className="panel" aria-labelledby="badge">
        <h2 id="badge">Badge</h2>
        {badgeUnavailable ? <p className="muted">The badge is not available right now. Ask the camp.</p> : null}
        {!badgeUnavailable && payload === null ? <p className="muted">No active badge. Ask the camp.</p> : null}
        {payload !== null ? (
          <BadgeCard personName={name} roleLabel="Child" campName={selected.name} payload={payload} />
        ) : null}
      </section>

      <section className="panel" aria-labelledby="attendance">
        <h2 id="attendance">Attendance and check-ins</h2>
        {checkIns.length === 0 ? <p className="muted">No check-ins yet.</p> : null}
        <ul className="parent-rows">
          {checkIns.map(c => (
            <li key={c.checkedInAt}>
              <span>{`In ${dateTime(c.checkedInAt)}${c.checkedOutAt ? `, out ${dateTime(c.checkedOutAt)}` : ''}`}</span>
              <span className="muted">{c.method}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
