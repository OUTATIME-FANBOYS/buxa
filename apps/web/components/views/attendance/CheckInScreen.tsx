import { notFound } from 'next/navigation';
import { authorize, isVolunteerView } from '@buxa/domain';
import { CHECK_IN_TABS, resolveCheckInTab, type CheckInTab } from '@buxa/shared';
import { Empty } from '@/components/components';
import { PageHeader } from '@/components/components';
import { CheckInConsole, CheckInTabs } from '@/components/components/attendance';
import {
  DeskFamilyCheckIn,
  KioskLinksPanel,
  PhonesVerifiedPanel,
  type DeviceLine,
} from '@/components/components/attendance/gate';
import {
  campActor,
  campClock,
  loadCheckInSessions,
  loadDeskDevices,
  loadKioskAdmin,
} from '@buxa/server/composers/index.server';
import { checkInAccessOf, withMemberOptions } from '@buxa/server/composers/members/withMemberOptions';

type SearchParams = Readonly<Record<string, string | string[] | undefined>>;

/**
 * The check-in page: one header, then tabs. Scan or find is the default (see CheckInTab). Every visible tab stays mounted and only the
 * open one is shown, so a check-in or a family code in progress is not lost when the person looks at another tab.
 * Without attendance:record the person gets a friendly answer, not an error. A teacher with check-in gets the scan desk alone: the
 * family and link tabs are staff-only, and the services scope what the teacher sees to their own campers. A volunteer gets the scan
 * desk alone too.
 */
export async function CheckInScreen({ searchParams }: { searchParams: SearchParams }) {
  const actor = await campActor();
  if (!actor) {
    notFound();
  }
  const teacherDesk = checkInAccessOf(await withMemberOptions(actor));
  if (!teacherDesk && !authorize(actor, 'attendance:record').allow) {
    return (
      <div className="page">
        <PageHeader title="Check-in" />
        {actor.archived ? (
          <Empty icon="users" title="This camp is archived" body="Arrivals cannot be recorded in an archived camp." />
        ) : (
          <Empty
            icon="users"
            title="Ask a staff member to check people in"
            body="Your role does not record arrivals."
          />
        )}
      </div>
    );
  }
  const { viewerZone, clockFormat } = await campClock(actor);
  const canOverride = authorize(actor, 'attendance:override').allow;
  const sessions = await loadCheckInSessions(actor);
  // The family desk and the link are for staff: a teacher and a volunteer get the scan desk alone.
  const scanOnly = teacherDesk || isVolunteerView(actor);
  const tabs: readonly CheckInTab[] = scanOnly ? ['scan'] : CHECK_IN_TABS;
  const tab: CheckInTab = scanOnly ? 'scan' : resolveCheckInTab(searchParams.tab);
  const devices = scanOnly ? null : await loadDeskDevices();
  const kiosk = scanOnly ? null : await loadKioskAdmin();
  const deviceLines: DeviceLine[] =
    devices?.kind === 'ok'
      ? devices.value.map(d => ({
          deviceId: d.deviceId,
          householdName: d.householdName,
          issuedOn: d.issuedAt.toISOString().slice(0, 10),
          expiresOn: d.expiresAt.toISOString().slice(0, 10),
          revoked: d.revokedAt !== null,
        }))
      : [];

  return (
    <div className="page">
      <PageHeader
        title="Check-in"
        subtitle={
          scanOnly
            ? 'Check people in: scan a badge or find a name.'
            : 'Check people in: scan a badge, find a name, or check in a family by email or phone.'
        }
      />
      {tabs.length > 1 && <CheckInTabs tabs={tabs} active={tab} />}
      <div hidden={tab !== 'scan'}>
        <CheckInConsole timeZone={viewerZone} clockFormat={clockFormat} canOverride={canOverride} sessions={sessions} />
      </div>
      {!scanOnly && (
        <>
          <div hidden={tab !== 'family'} className="checkin-family">
            <DeskFamilyCheckIn />
            <section className="buxa:grid buxa:gap-3" aria-labelledby="phones-verified-heading">
              <h2 id="phones-verified-heading" className="people-heading">
                Verified phones
              </h2>
              <PhonesVerifiedPanel devices={deviceLines} />
            </section>
          </div>
          <div hidden={tab !== 'link'} className="checkin-family">
            {kiosk?.kind === 'ok' ? (
              <KioskLinksPanel
                sessions={kiosk.value.sessions}
                links={kiosk.value.links.map(({ linkId, sessionId, sessionName, token }) => ({
                  linkId,
                  sessionId,
                  sessionName,
                  token,
                }))}
              />
            ) : (
              <p className="muted">{kiosk?.message}</p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
