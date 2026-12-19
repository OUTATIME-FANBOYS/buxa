import type { StaffOnSite, TodayAtCamp } from '@buxa/shared/home/homeData';
import { ProgressRing } from '@/components/elements';
import { StatCard } from './StatCard';

/**
 * Today at camp as one row of stat cards, all the same card: campers checked in and on site, staff on site as a ring, and the classes
 * running now. A figure the viewer may not read has no card. The check-in line uses the daily series, the only figure with one.
 */
export function TodayStats({
  today,
  classesRunning,
  staff,
  checkIns,
}: {
  today: TodayAtCamp | null;
  classesRunning: number | null;
  staff: StaffOnSite | null;
  /** The check-ins per day behind "Checked in today", oldest first. Null when there is no daily series. */
  checkIns: number[] | null;
}) {
  const staffPercent = staff && staff.total > 0 ? Math.round((staff.onSite / staff.total) * 100) : 0;
  const hasCards =
    (today !== null && (today.checkedInToday !== null || today.onSite !== null)) ||
    classesRunning !== null ||
    staff !== null;
  if (!hasCards) {
    return null;
  }

  return (
    <div className="stats stats-home" aria-label="Today at camp">
      {today !== null && today.checkedInToday !== null && (
        <StatCard
          label="Checked in today"
          value={today.checkedInToday}
          tone="ok"
          icon="check"
          note="People checked in"
          spark={checkIns ? { values: checkIns, ariaLabel: 'Check-ins per day, last 14 days' } : undefined}
        />
      )}
      {today !== null && today.onSite !== null && (
        <StatCard label="On site now" value={today.onSite} tone="info" icon="users" note="Campers on site" />
      )}
      {staff !== null && (
        <StatCard
          label="Staff on site"
          value={staff.onSite}
          tone="brand"
          icon="user"
          note={`of ${staff.total} staff`}
          figure={
            <ProgressRing
              value={staffPercent}
              size={28}
              stroke={3}
              showValue={false}
              summary={`${staff.onSite} of ${staff.total} staff on site`}
            />
          }
        />
      )}
      {classesRunning !== null && (
        <StatCard
          label="Classes running now"
          value={classesRunning}
          tone="warn"
          icon="calendar"
          note={classesRunning === 1 ? 'Class in session' : 'Classes in session'}
        />
      )}
    </div>
  );
}
