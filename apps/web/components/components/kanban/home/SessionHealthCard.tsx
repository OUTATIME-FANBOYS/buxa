import Link from 'next/link';
import type { SessionHealth } from '@buxa/shared/home/homeData';
import { Pill, Ring } from '@/components/elements';

/**
 * The health of the live session: how many of its places are filled, with the waitlist and the campers not yet placed. Renders nothing
 * when there is no live session to show.
 */
export function SessionHealthCard({ health }: { health: SessionHealth | null }) {
  if (health === null) {
    return null;
  }
  const percent = health.places > 0 ? Math.round((health.filled / health.places) * 100) : 0;

  return (
    <section className="panel" aria-labelledby="session-health-title">
      <div className="panel-head">
        <h2 id="session-health-title">{health.name}</h2>
        <Link className="link" href={health.href}>
          Open session
        </Link>
      </div>
      <div className="home-health-row">
        <Ring
          value={percent}
          size={96}
          stroke={9}
          label="filled"
          summary={`${health.filled} of ${health.places} places filled`}
        />
        <div>
          <p className="stat-num">
            {health.filled} of {health.places}
          </p>
          <p className="muted small">places filled</p>
        </div>
      </div>
      <div className="home-tags">
        <Pill tone={health.waitlisted > 0 ? 'warn' : 'neutral'} size="sm">
          {health.waitlisted} waitlisted
        </Pill>
        {health.unplaced !== null && (
          <Pill tone={health.unplaced > 0 ? 'warn' : 'neutral'} size="sm">
            {health.unplaced} unplaced
          </Pill>
        )}
      </div>
    </section>
  );
}
