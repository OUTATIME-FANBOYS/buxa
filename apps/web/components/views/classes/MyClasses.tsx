import { notFound } from 'next/navigation';
import { Empty, PageHeader } from '@/components/components';
import { ProfileBadges } from '@/components/components/people/badge';
import { Pill } from '@/components/elements';
import { campClock, currentActor, loadMyClasses } from '@buxa/server/composers/index.server';
import { loadProfileBadges } from '@buxa/server/composers/people/loadProfileBadges';
import { isInstructorView, toLocalDate } from '@buxa/domain';
import { formatCampDateTime, formatCampTime } from '@buxa/shared';
import { classRegisterPath } from '@/config/routes';
import { Button } from '@/components/atoms';

/**
 * The teacher's own classes, grouped by session: each session's name and dates, then each class with its time range (in camp time),
 * ages and location, and the register once its day has come. Not a teacher: not found. The list is scoped on the server, so only assigned classes arrive here.
 * The teacher's own badge sits at the top, the same section the profile shows; a teacher's children are not on this page.
 */
export async function MyClasses() {
  const actor = await currentActor();
  if (!actor || !isInstructorView(actor)) {
    notFound();
  }
  const loaded = await loadMyClasses(actor);
  if (!loaded.ok) {
    notFound();
  }
  const { timeZone, clockFormat } = await campClock(actor);
  const sessions = loaded.value;
  const { campName, badges } = await loadProfileBadges();
  // The next class to start, or the one still running: the first whose end is still ahead of now.
  const now = Date.now();
  const today = toLocalDate(new Date(now), timeZone);
  const next = sessions
    .flatMap(session => session.classes)
    .filter(cls => new Date(cls.endsAt).getTime() > now)
    .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime())[0];

  return (
    <div className="page">
      <PageHeader
        title="My classes"
        subtitle="The classes you are assigned to, grouped by session. Times are in camp time."
      />
      <ProfileBadges badges={badges.filter(badge => badge.self)} campName={campName} />
      {next && (
        <section className="panel my-classes-next" aria-labelledby="my-classes-next-heading">
          <div className="row">
            <Pill tone="brand" dot={false}>
              Next class
            </Pill>
          </div>
          <h2 id="my-classes-next-heading">{next.name}</h2>
          <p className="muted">
            {formatCampDateTime(next.startsAt, timeZone, clockFormat)} to{' '}
            {formatCampTime(next.endsAt, timeZone, clockFormat)}
            {' · '}
            {next.location} · Ages {next.ageRange.minAge} to {next.ageRange.maxAge}
          </p>
        </section>
      )}
      {sessions.length === 0 ? (
        <Empty icon="calendar" title="No classes yet" body="You are not assigned to any classes yet." />
      ) : (
        sessions.map(session => (
          <section key={session.id} className="my-classes-session" aria-labelledby={`session-${session.id}`}>
            <h2 id={`session-${session.id}`}>{session.name}</h2>
            <p className="muted">
              {session.startsOn && session.endsOn ? `${session.startsOn} to ${session.endsOn}` : 'Dates not set yet'}
            </p>
            <div className="table-wrap">
              <table className="table">
                <caption className="sr-only">Your classes in {session.name}, in camp time</caption>
                <thead>
                  <tr>
                    <th scope="col">Class</th>
                    <th scope="col">Time</th>
                    <th scope="col">Ages</th>
                    <th scope="col">Location</th>
                    <th scope="col">
                      <span className="sr-only">Register</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {session.classes.map(cls => (
                    <tr key={cls.id}>
                      <td>{cls.name}</td>
                      <td>
                        {formatCampDateTime(cls.startsAt, timeZone, clockFormat)} to{' '}
                        {formatCampTime(cls.endsAt, timeZone, clockFormat)}
                      </td>
                      <td>
                        {cls.ageRange.minAge} to {cls.ageRange.maxAge}
                      </td>
                      <td>{cls.location}</td>
                      <td>
                        {toLocalDate(new Date(cls.startsAt), timeZone) <= today && (
                          <Button
                            variant="glass"
                            size="sm"
                            href={classRegisterPath(cls.id)}
                            aria-label={`Register for ${cls.name}, ${formatCampDateTime(cls.startsAt, timeZone, clockFormat)}`}
                          >
                            Register
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))
      )}
    </div>
  );
}
