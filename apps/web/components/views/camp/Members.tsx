import { notFound } from 'next/navigation';
import { can, holdsAction } from '@buxa/domain';
import { loadMembers, loadTeacherOptions, campContext } from '@buxa/server/composers/index.server';
import { getRuntime } from '@buxa/server/shared/runtime';
import { TeamAccess } from '@/components/components/camp';

export async function Members() {
  const { actor } = await campContext();
  // A teacher has no team page in the sidebar, and the page does not open for them by address either.
  if (!can(actor, 'members:read')) {
    notFound();
  }
  const { members } = await loadMembers(actor);
  const teacherOptions = await loadTeacherOptions(actor, members);
  const subtitle = `${members.length} ${members.length === 1 ? 'person has' : 'people have'} access to this camp.`;
  // Shown to whoever holds the action; the server still checks each change (a button needs no target, so `can` would refuse it).
  const canManage = holdsAction(actor, 'members:change_role');

  return (
    <div className="page">
      <TeamAccess
        members={members}
        subtitle={subtitle}
        showEmail={can(actor, 'members:read_contact')}
        teacherOptions={teacherOptions}
        canManage={canManage}
        currentUserId={actor.userId}
        familyPortalOn={getRuntime().config.parentPortal}
      />
    </div>
  );
}
