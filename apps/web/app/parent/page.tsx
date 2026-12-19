import type { Metadata } from 'next';
import Link from 'next/link';
import { getRuntime } from '@buxa/server/shared/runtime';
import { requireSession } from '@buxa/server/shared/session/index';
import { badgeCipher } from '@buxa/server/credentials/badgeCipher';
import { childBadgePayload } from '@buxa/server/guardian/guardianPortal';
import { parentHomeFor } from '@buxa/server/composers/home/getHomeData';
import { ParentHome, greetingFor, type ParentBadge } from '@/components/components/parent';

export const metadata: Metadata = { title: 'Home' };

/** The camp-local hour of now, for the greeting. The first child's camp sets the zone; with no child the server's hour is used. */
function campHour(timeZone: string | null): number {
  const zone = timeZone ?? undefined;

  return Number(
    new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: 'numeric', hourCycle: 'h23' }).format(new Date()),
  );
}

/**
 * The parent home. Only the signed-in guardian's children and their week, in camp time (the server builds it). The badge is shown for
 * the first child only; if it cannot be opened, the card is removed. No task data is read here.
 */
export default async function Page() {
  const session = await requireSession();
  const pool = getRuntime().pool;
  const home = await parentHomeFor(session.user.id, session.user.firstName);
  const clock = session.user.clockFormat ?? '24h';

  if (home.children.length === 0) {
    return (
      <div className="parent-page">
        <section className="panel" aria-live="polite">
          <h1 className="parent-section-title">No children linked yet</h1>
          <p className="muted">Ask the camp for a parent link. Once it is linked, your children appear here.</p>
          <Link className="parent-link" href="/parent/contact">
            Your contact details
          </Link>
        </section>
      </div>
    );
  }

  const first = home.children[0];
  let badge: (ParentBadge & { childId: string; campId: string }) | null = null;
  try {
    const payload = await childBadgePayload(pool, badgeCipher, session.user.id, first.campId, first.id);
    if (payload) {
      badge = {
        childId: first.id,
        campId: first.campId,
        childName: `${first.givenName} ${first.familyName}`,
        campName: first.campName,
        payload,
      };
    }
  } catch {
    badge = null;
  }

  return (
    <ParentHome
      firstName={home.firstName}
      greeting={greetingFor(campHour(first.timeZone))}
      kids={home.children}
      week={home.week}
      clock={clock}
      badge={badge}
    />
  );
}
