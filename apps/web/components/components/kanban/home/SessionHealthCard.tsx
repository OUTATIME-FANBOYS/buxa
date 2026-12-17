import Link from 'next/link';
import type { SessionHealth } from '@buxa/shared/home/homeData';
import { ProgressRing, Tag } from '@/components/elements';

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
      <div className="buxa:flex buxa:flex-wrap buxa:items-center buxa:gap-6">
        <ProgressRing
          value={percent}
          label="filled"
          size={96}
          stroke={9}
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
        <Tag tone={health.waitlisted > 0 ? 'warning' : 'neutral'}>{health.waitlisted} waitlisted</Tag>
        {health.unplaced !== null && (
          <Tag tone={health.unplaced > 0 ? 'warning' : 'neutral'}>{health.unplaced} unplaced</Tag>
        )}
      </div>
    </section>
  );
}
