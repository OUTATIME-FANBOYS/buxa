import type { Metadata } from 'next';
import { authorize, can, isInstructorView } from '@buxa/domain';
import { getRuntime } from '@buxa/server/shared/runtime';
import { campClock, campContext, loadCampProfile } from '@buxa/server/composers/index.server';
import { activityView } from '@/components/components/assistant';
import { SettingsPage } from '@/components/views/kanban';
import { listArchivedCamps } from '@/actions/camp';

export const metadata: Metadata = { title: 'Settings' };

/**
 * Settings for the camp. The person's own settings are on /account. An archived camp is read-only: no camp name card and no
 * danger zone. Rename and archive follow org:update and org:archive (owner and admin); delete is the owner only (org:delete).
 */
export default async function Page() {
  const { actor, camp } = await campContext();
  const org = await loadCampProfile(actor);
  const archivedCamps = await listArchivedCamps();
  const archived = archivedCamps.some(c => c.id === camp.orgId);

  // The same rule as before the section moved here: org:update, the owner and admins.
  const settings = !archived && can(actor, 'org:update') ? await getRuntime().services.assistant.settings(actor) : null;
  const assistant = settings && { ...settings, activity: activityView(settings.activity, await campClock(actor)) };

  return (
    <SettingsPage
      camp={{
        id: camp.orgId,
        name: org.name,
        holdMinutes: org.holdMinutes,
        timezone: org.timezone,
        canRename: authorize(actor, 'org:update').allow,
        canArchive: authorize(actor, 'org:archive').allow,
        canDelete: authorize(actor, 'org:delete').allow,
        canManageFeed: authorize(actor, 'org:update').allow,
        isInstructor: isInstructorView(actor),
        archived,
      }}
      archivedCamps={archivedCamps}
      assistant={assistant}
    />
  );
}
