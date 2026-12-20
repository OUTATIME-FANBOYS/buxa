import Link from 'next/link';
import type { SessionHealth } from '@buxa/shared/home/homeData';
import { ProgressRing, Tag } from '@/components/elements';

/**
 * The health of each live session: how many of its places are filled, with the waitlist and the campers not yet placed. One panel per
 * session, in the order the server sent them. Renders nothing when there is no live session to show.
 */
export function SessionHealthCard({ health }: { health: readonly SessionHealth[] }) {
  if (health.length === 0) {
    return null;
  }

  return (
    <div className="home-sessions">
      {health.map(session => (
        <SessionHealthPanel key={session.sessionId} health={session} />
      ))}
    </div>
  );
}

function SessionHealthPanel({ health }: { health: SessionHealth }) {
  const percent = health.places > 0 ? Math.round((health.filled / health.places) * 100) : 0;
  const titleId = `session-health-${health.sessionId}`;

  return (
    <section className="panel home-session" aria-labelledby={titleId}>
      <div className="panel-head">
        <h2 id={titleId}>
          <Link className="home-session-link" href={health.href}>
            {health.name}
          </Link>
        </h2>
      </div>
      <div className="buxa:flex buxa:flex-wrap buxa:items-center buxa:gap-6">
        <ProgressRing
          value={percent}
          size={56}
          stroke={6}
          compact
          tone={percent >= 75 ? 'success' : 'accent'}
          summary={`${health.filled} of ${health.places} places filled`}
        />
        <div>
          <p className="stat-num">
            {health.filled} of {health.places}
          </p>
          <p className="muted small">places filled</p>
        </div>
      </div>
      <div className="buxa:flex buxa:flex-wrap buxa:gap-2">
        <Tag dot={false} glass tone={health.waitlisted > 0 ? 'info' : 'neutral'}>
          {health.waitlisted} waitlisted
        </Tag>
        {health.unplaced !== null && (
          <Tag dot={false} glass tone={health.unplaced > 0 ? 'warning' : 'neutral'}>
            {health.unplaced} unplaced
          </Tag>
        )}
      </div>
    </section>
  );
}
