import type { ReactNode } from 'react';
import type {
  CamperAlert,
  HomeClass,
  HomeTask,
  TaskSummary,
  TeacherHome as TeacherHomeData,
} from '@buxa/shared/home/homeData';
import { boardPath, portalRosterPath, ROUTES } from '@buxa/shared/config/routes';
import { Button } from '@/components/atoms';
import { TAG } from '@/components/elements';

/** Meetings listed in "This week". */
const WEEK_ROWS = 5;
/** Campers listed on the alerts card before the rest are counted. */
const ALERT_ROWS = 5;

const grid: React.CSSProperties = {
  display: 'grid',
  gap: 'var(--s5)',
  gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
  alignItems: 'start',
};

/** A time of day in the camp's zone, so every browser shows the same wall-clock time. */
function clockTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(
    new Date(iso),
  );
}

/** A short day in the camp's zone, for example "Mon 4 Jan". */
function shortDay(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short' }).format(
    new Date(iso),
  );
}

/** The camp's local day as "Mon 4 Jan". The day is YYYY-MM-DD, so it is read at noon UTC, where no zone changes the date. */
function campDayLabel(day: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(
    new Date(`${day}T12:00:00Z`),
  );
}

/** "Starts in 1 h 10 min", or null when the class has started or the time is not known. */
function startsIn(startsAt: string, now: Date): string | null {
  const minutes = Math.round((Date.parse(startsAt) - now.getTime()) / 60_000);
  if (minutes <= 0) {
    return null;
  }
  if (minutes < 60) {
    return `Starts in ${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  return rest === 0 ? `Starts in ${hours} h` : `Starts in ${hours} h ${rest} min`;
}

/** Good morning, afternoon or evening, by the camp's hour. */
function greeting(now: Date, timeZone: string): string {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hour12: false }).format(now));
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';

  return 'Good evening';
}

function Card({ title, action, children, id }: { title: string; action?: ReactNode; children: ReactNode; id: string }) {
  return (
    <section className="panel" aria-labelledby={id}>
      <div className="panel-head">
        <h2 id={id}>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function TodayCard({ home, today, now }: { home: TeacherHomeData; today: HomeClass | null; now: Date }) {
  const { camp } = home;
  const roster = home.todayRoster;

  if (today === null) {
    const next = home.nextClass;

    return (
      <section className="panel" aria-labelledby="teacher-today">
        <h2 id="teacher-today">
          {next === null ? 'No class today.' : `No class today. Next: ${shortDay(next.startsAt, camp.timeZone)}`}
        </h2>
      </section>
    );
  }

  const soon = startsIn(today.startsAt, now);
  const more = (home.todayClasses?.length ?? 1) - 1;

  return (
    <section className="panel" aria-labelledby="teacher-today">
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 'var(--s3)' }}>
        <div style={{ display: 'grid', gap: 'var(--s2)' }}>
          <div style={{ display: 'flex', gap: 'var(--s2)', flexWrap: 'wrap' }}>
            <span className={`tag ${TAG}`}>Today</span>
            {soon !== null && <span className={`tag ${TAG}`}>{soon}</span>}
          </div>
          <h2 id="teacher-today" style={{ fontSize: 'var(--fs-h)' }}>
            {today.className}
          </h2>
          <p className="muted" style={{ margin: 0 }}>
            {[
              clockTime(today.startsAt, camp.timeZone),
              today.location,
              roster === null ? null : `${roster.campers} campers`,
              roster?.ageMin != null && roster.ageMax != null ? `Ages ${roster.ageMin}–${roster.ageMax}` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {more > 0 && <p className="muted small" style={{ margin: 0 }}>{`${more} more today`}</p>}
        </div>
        <div style={{ display: 'flex', gap: 'var(--s2)', flexWrap: 'wrap' }}>
          {roster !== null && (
            <Button href={portalRosterPath(today.id)} variant="secondary">
              Roster
            </Button>
          )}
          {home.canCheckIn && (
            <Button href={ROUTES.attendance} variant="primary">
              Take attendance
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

function AlertsCard({ alerts }: { alerts: CamperAlert[] }) {
  return (
    <Card
      title="Campers with alerts"
      id="teacher-alerts"
      action={<span className={`tag ${TAG}`}>{`${alerts.length} campers`}</span>}
    >
      <ul className="plain-list" style={{ display: 'grid', gap: 'var(--s2)' }}>
        {alerts.slice(0, ALERT_ROWS).map(alert => (
          <li
            key={alert.camperId}
            className="panel-row"
            style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--s3)' }}
          >
            <span>{alert.name}</span>
            <span className={`tag ${TAG}`}>{alert.label}</span>
          </li>
        ))}
      </ul>
      {alerts.length > ALERT_ROWS && <p className="muted small">{`and ${alerts.length - ALERT_ROWS} more`}</p>}
    </Card>
  );
}

function WeekCard({ classes, timeZone }: { classes: HomeClass[]; timeZone: string }) {
  return (
    <Card
      title="This week"
      id="teacher-week"
      action={
        <Button href={ROUTES.myClasses} variant="ghost" size="sm">
          All meetings
        </Button>
      }
    >
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr className="muted small">
            <th scope="col" style={{ textAlign: 'left', fontWeight: 500, padding: '6px 0' }}>
              Day
            </th>
            <th scope="col" style={{ textAlign: 'left', fontWeight: 500, padding: '6px 0' }}>
              Time
            </th>
            <th scope="col" style={{ textAlign: 'left', fontWeight: 500, padding: '6px 0' }}>
              Class
            </th>
          </tr>
        </thead>
        <tbody>
          {classes.slice(0, WEEK_ROWS).map(cls => (
            <tr key={`${cls.id}-${cls.startsAt}`}>
              <td style={{ padding: '6px 0' }}>{shortDay(cls.startsAt, timeZone)}</td>
              <td style={{ padding: '6px 0' }}>{clockTime(cls.startsAt, timeZone)}</td>
              <td style={{ padding: '6px 0' }}>{cls.className}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function TaskRow({ task }: { task: HomeTask }) {
  return (
    <li className="panel-row" style={{ display: 'grid', gap: 'var(--s1)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--s3)', alignItems: 'center' }}>
        {task.restricted ? (
          <span>Task hidden</span>
        ) : (
          <a className="link" href={boardPath(task.boardId)}>
            {task.title}
          </a>
        )}
        {task.restricted && <span className={`tag ${TAG}`}>Restricted</span>}
        {!task.restricted && task.overdue && (
          <span className={`tag ${TAG}`} style={{ color: 'var(--danger)' }}>
            Overdue
          </span>
        )}
        {!task.restricted && !task.overdue && task.dueSoon && (
          <span className={`tag ${TAG}`} style={{ color: 'var(--warn)' }}>
            Due soon
          </span>
        )}
      </div>
      {task.restricted ? (
        <p className="muted small" style={{ margin: 0 }}>
          Mentions a child. Needs child details access.
        </p>
      ) : (
        task.due !== null && (
          <p className="muted small" style={{ margin: 0 }}>
            {`Due ${campDayLabel(task.due)}`}
          </p>
        )
      )}
    </li>
  );
}

function TasksCard({ tasks }: { tasks: TaskSummary }) {
  return (
    <Card
      title="My tasks"
      id="teacher-tasks"
      action={
        <Button href={ROUTES.boards} variant="ghost" size="sm">
          Open
        </Button>
      }
    >
      <ul className="plain-list" style={{ display: 'grid', gap: 'var(--s2)' }}>
        {tasks.rows.map(task => (
          <TaskRow key={task.id} task={task} />
        ))}
      </ul>
      <p className="muted small" style={{ margin: 0 }}>
        Only tasks assigned to you, from boards you belong to.
      </p>
    </Card>
  );
}

/**
 * The teacher's home (the instructor view). Each card is built only when it has something to say: a card with no data is not
 * rendered, so the grid never shows an empty slot. No camp-wide numbers appear here.
 */
export function TeacherHome({ home, now = new Date() }: { home: TeacherHomeData; now?: Date }) {
  const { camp } = home;
  const today = home.todayClasses?.[0] ?? null;
  const alerts = home.alerts !== null && home.alerts.length > 0 ? home.alerts : null;
  const week = home.thisWeek !== null && home.thisWeek.length > 0 ? home.thisWeek : null;
  const tasks = home.tasks !== null && home.tasks.open > 0 ? home.tasks : null;

  return (
    <section
      aria-labelledby="teacher-home-title"
      style={{ display: 'grid', gap: 'var(--s5)', fontFamily: 'var(--font)' }}
    >
      <header>
        <h1 id="teacher-home-title">{`${greeting(now, camp.timeZone)}, ${home.firstName}`}</h1>
        <p className="muted" style={{ margin: 0 }}>{`${camp.name} · ${campDayLabel(camp.today)}`}</p>
      </header>

      {home.todayClasses !== null && <TodayCard home={home} today={today} now={now} />}

      <div style={grid}>
        {alerts !== null && <AlertsCard alerts={alerts} />}
        {week !== null && home.thisWeek !== null && <WeekCard classes={week} timeZone={camp.timeZone} />}
        {tasks !== null && <TasksCard tasks={tasks} />}
      </div>
    </section>
  );
}
