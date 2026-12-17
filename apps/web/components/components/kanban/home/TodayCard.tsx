import type { StaffOnSite, TodayAtCamp } from '@buxa/shared/home/homeData';
import { ProgressRing } from '@/components/elements';
import { campDayLabel } from './campDate';

/**
 * Today at camp: the campers checked in and on site, the staff on site as a ring, and the classes running now. Each figure is shown only
 * when the viewer may read it; the card is removed when none is.
 */
export function TodayCard({
  day,
  today,
  classesRunning,
  staff,
}: {
  /** The camp's day, `YYYY-MM-DD`. */
  day: string;
  today: TodayAtCamp | null;
  classesRunning: number | null;
  staff: StaffOnSite | null;
}) {
  const hasCampers = today !== null && (today.checkedInToday !== null || today.onSite !== null);
  if (!hasCampers && classesRunning === null && staff === null) {
    return null;
  }
  const staffPercent = staff && staff.total > 0 ? Math.round((staff.onSite / staff.total) * 100) : 0;

  return (
    <section className="panel" aria-labelledby="today-at-camp-title">
      <div className="panel-head">
        <h2 id="today-at-camp-title">Today at camp</h2>
        <span className="pill pill-sm tone-neutral">{campDayLabel(day)}</span>
      </div>
      <div className="buxa:flex buxa:flex-wrap buxa:items-center buxa:gap-6">
        {today !== null && today.checkedInToday !== null && (
          <div>
            <p className="stat-num">{today.checkedInToday}</p>
            <p className="muted small">people checked in today</p>
          </div>
        )}
        {today !== null && today.onSite !== null && (
          <div>
            <p className="stat-num">{today.onSite}</p>
            <p className="muted small">on site now</p>
          </div>
        )}
        {staff !== null && (
          <ProgressRing
            value={staffPercent}
            size={84}
            stroke={8}
            label="staff on site"
            summary={`${staff.onSite} of ${staff.total} staff on site`}
          />
        )}
        {classesRunning !== null && (
          <div>
            <p className="stat-num">{classesRunning}</p>
            <p className="muted small">{classesRunning === 1 ? 'class running now' : 'classes running now'}</p>
          </div>
        )}
      </div>
    </section>
  );
}
