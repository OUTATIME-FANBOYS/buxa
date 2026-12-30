import Link from 'next/link';
import { notFound } from 'next/navigation';
import { isInstructorView } from '@buxa/domain';
import { formatCampDateTime, formatCampTime } from '@buxa/shared';
import { ROUTES, sessionPath } from '@/config/routes';
import { Empty, PageHeader } from '@/components/components';
import { ClassRegister } from '@/components/components/attendance/ClassRegister';
import { campClock, currentActor } from '@buxa/server/composers/index.server';
import { loadClassRegister } from '@buxa/server/composers/classes/loadClassRegister';

/** One class day's register, opened from My classes (instructors) or the session's class days (staff). Times are camp time. */
export async function ClassRegisterPage({ meetingId }: { meetingId: string }) {
  const actor = await currentActor();
  if (!actor) {
    notFound();
  }
  const loaded = await loadClassRegister(actor, meetingId);
  if (!loaded.ok) {
    notFound();
  }
  const { timeZone, clockFormat } = await campClock(actor);
  const register = loaded.value;
  const instructor = isInstructorView(actor);

  return (
    <div className="page">
      <nav aria-label="Breadcrumb" className="muted">
        <Link
          className="link"
          href={
            instructor
              ? ROUTES.myClasses
              : `${sessionPath(register.sessionId)}?days=${encodeURIComponent(register.seriesId)}#days`
          }
        >
          {instructor ? 'My classes' : register.sessionName}
        </Link>{' '}
        / Register
      </nav>
      <PageHeader
        title={register.className}
        subtitle={`${formatCampDateTime(register.startsAt, timeZone, clockFormat)} to ${formatCampTime(register.endsAt, timeZone, clockFormat)}`}
      />
      {register.rows.length === 0 ? (
        <Empty icon="users" title="No campers" body="No one is scheduled for this class day." />
      ) : (
        <ClassRegister meetingId={register.meetingId} rows={register.rows} editable={register.editable} />
      )}
    </div>
  );
}
