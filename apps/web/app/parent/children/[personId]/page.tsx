import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { BadgeCard } from '@/components/components/people/badge';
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

const dateTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-AU') : '');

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

  return (
    <main className="stack">
      <h1>{name}</h1>
      <p className="muted">{selected.name}</p>

      <section className="stack" aria-labelledby="details">
        <h2 id="details">Details</h2>
        <p>{`Date of birth: ${child.dateOfBirth}`}</p>
        <p>
          {child.emergencyContactName
            ? `Emergency contact: ${child.emergencyContactName}, ${child.emergencyContactRelationship ?? ''} ${child.emergencyContactPhone ?? ''}`
            : 'No emergency contact on file.'}
        </p>
        <h3>Classes</h3>
        {child.classes.length === 0 ? <p className="muted">Not enrolled in a class.</p> : null}
        <ul>
          {child.classes.map(c => (
            <li key={`${c.name}-${c.location}`}>{`${c.name}, ${c.location}`}</li>
          ))}
        </ul>
      </section>

      <section className="stack" aria-labelledby="membership">
        <h2 id="membership">Membership and registration</h2>
        {memberships.length === 0 ? <p className="muted">No membership.</p> : null}
        <ul>
          {memberships.map(m => (
            <li key={`${m.plan}-${m.startsOn}`}>
              {`${m.plan}: ${m.startsOn} to ${m.endsOn}${m.revokedAt ? ' (revoked)' : ''}`}
            </li>
          ))}
        </ul>
        {registrations.length === 0 ? <p className="muted">No registration.</p> : null}
        {registrations.map(r => (
          <div key={r.registrationId}>
            <p>{`Registration: ${r.status}, submitted ${dateTime(r.submittedAt)}`}</p>
            <ul>
              {r.files.map((f, i) => (
                <li key={`${f.name}-${i}`}>{`${f.name} (${f.reviewStatus})`}</li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      <section className="stack" aria-labelledby="badge">
        <h2 id="badge">Badge</h2>
        {badgeUnavailable ? <p className="muted">The badge is not available right now. Ask the camp.</p> : null}
        {!badgeUnavailable && payload === null ? <p className="muted">No active badge. Ask the camp.</p> : null}
        {payload !== null ? (
          <BadgeCard personName={name} roleLabel="Child" campName={selected.name} payload={payload} />
        ) : null}
      </section>

      <section className="stack" aria-labelledby="attendance">
        <h2 id="attendance">Attendance and check-ins</h2>
        {checkIns.length === 0 ? <p className="muted">No check-ins yet.</p> : null}
        <ul>
          {checkIns.map(c => (
            <li key={c.checkedInAt}>
              {`In ${dateTime(c.checkedInAt)}${c.checkedOutAt ? `, out ${dateTime(c.checkedOutAt)}` : ''} (${c.method})`}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
