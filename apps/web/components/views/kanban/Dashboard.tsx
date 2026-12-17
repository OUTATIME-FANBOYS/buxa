'use client';

import type { AdminHome, CampHomeData, HomeData } from '@buxa/shared/home/homeData';
import { PageHeader } from '@/components/components';
import { greetingFor } from '@buxa/shared';
import {
  CheckInsPanel,
  NeedsAttentionCard,
  SessionHealthCard,
  TasksCard,
  TodayCard,
  TodayStats,
  UpcomingClassesCard,
  campDayLabel,
  campInstantDay,
  campInstantTime,
  type UpcomingClassRow,
} from '@/components/components/kanban/home';

/** The greeting for the hour on this screen. */
const greeting = (firstName: string) => `${greetingFor(new Date().getHours())}, ${firstName}`;

/** The admin home: today at camp, needs attention beside tasks, the session, the classes, and the check-in trend when there is data for it. */
function AdminDashboard({ data }: { data: AdminHome }) {
  const checkIns = data.checkInsByDay;
  const hasCheckIns = checkIns !== null && checkIns.days.some(day => day.count > 0);
  const lastFourteen = checkIns?.days.slice(-14).map(day => day.count) ?? null;

  return (
    <div className="page">
      <PageHeader title={greeting(data.firstName)} subtitle={`${data.camp.name} · ${campDayLabel(data.camp.today)}`} />
      <TodayStats
        today={data.today}
        classesRunning={data.classesRunning}
        staff={data.staffOnSite}
        checkIns={lastFourteen}
      />
      <div className="home-row home-row-even">
        <NeedsAttentionCard attention={data.attention} />
        <TasksCard tasks={data.tasks} today={data.camp.today} />
      </div>
      <SessionHealthCard health={data.sessionHealth} />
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
      <PageHeader title={greeting(data.firstName)} subtitle={`${data.camp.name} · ${campDayLabel(data.camp.today)}`} />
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
