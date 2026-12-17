'use client';

import type { AdminHome, CampHomeData, HomeData } from '@buxa/shared/home/homeData';
import { CheckInsPanel } from '@/components/components/kanban/home/CheckInsPanel';
import { NeedsAttentionCard } from '@/components/components/kanban/home/NeedsAttentionCard';
import { SessionHealthCard } from '@/components/components/kanban/home/SessionHealthCard';
import { TasksCard } from '@/components/components/kanban/home/TasksCard';
import { TodayCard } from '@/components/components/kanban/home/TodayCard';
import { UpcomingClassesCard, type UpcomingClassRow } from '@/components/components/kanban/home/UpcomingClassesCard';
import { campInstantDay, campInstantTime, campDayLabel } from '@/components/components/kanban/home/campDate';
import { PageHeader } from '@/components/components/shared/PageHeader';

/** The admin home: needs attention, today, the session, tasks, the classes, and the check-in trend when there is data for it. */
function AdminDashboard({ data }: { data: AdminHome }) {
  const checkIns = data.checkInsByDay;
  const hasCheckIns = checkIns !== null && checkIns.days.some(day => day.count > 0);

  return (
    <div className="page">
      <PageHeader
        title={`Good morning, ${data.firstName}`}
        subtitle={`${data.camp.name} · ${campDayLabel(data.camp.today)}`}
      />
      <NeedsAttentionCard attention={data.attention} />
      <TodayCard
        day={data.camp.today}
        today={data.today}
        classesRunning={data.classesRunning}
        staff={data.staffOnSite}
      />
      <div className="home-row home-row-even">
        <SessionHealthCard health={data.sessionHealth} />
        <TasksCard tasks={data.tasks} today={data.camp.today} />
      </div>
      <UpcomingClassesCard
        rows={data.upcomingClasses === null ? null : data.upcomingClasses.map(c => ({ ...c, id: c.id }))}
      />
      {hasCheckIns && <CheckInsPanel series={checkIns} />}
    </div>
  );
}

/** The plain camp home: a viewer who is not staff and not an instructor. Today at camp and the upcoming classes only. */
function CampDashboard({ data }: { data: CampHomeData }) {
  const { timeZone } = data.camp;
  const rows: UpcomingClassRow[] | null =
    data.upcomingClasses === null
      ? null
      : data.upcomingClasses.map(c => ({
          id: c.id,
          className: c.className,
          day: campInstantDay(c.startsAt, timeZone),
          time: campInstantTime(c.startsAt, timeZone),
          location: c.location,
        }));

  return (
    <div className="page">
      <PageHeader
        title={`Good morning, ${data.firstName}`}
        subtitle={`${data.camp.name} · ${campDayLabel(data.camp.today)}`}
      />
      <TodayCard day={data.camp.today} today={data.today} classesRunning={null} staff={null} />
      <UpcomingClassesCard rows={rows} />
    </div>
  );
}

/**
 * Home for the signed-in person. The server chose the shape (getHomeData); this screen renders only what it sent. Cards with nothing
 * to say are removed by the cards themselves.
 */
export function Dashboard({ data }: { data: HomeData }) {
  if (data.kind === 'admin') {
    return <AdminDashboard data={data} />;
  }
  if (data.kind === 'camp') {
    return <CampDashboard data={data} />;
  }

  return null;
}
