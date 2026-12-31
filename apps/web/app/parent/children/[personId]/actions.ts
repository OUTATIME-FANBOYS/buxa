'use server';
import { notFound, redirect } from 'next/navigation';
import { isUuid } from '@buxa/domain';
import { getRuntime } from '@buxa/server/shared/runtime';
import { requireSession } from '@buxa/server/shared/session/index';
import { childDetail, guardedCamps } from '@buxa/server/guardian/guardianPortal';
import { signCurrentWaiver, WaiverChangedError } from '@buxa/server/waivers/waivers';

const text = (form: FormData, name: string): string => {
  const value = form.get(name);

  return typeof value === 'string' ? value : '';
};

/**
 * Signs the waiver version that was on screen for one child. The camp and the child must be ones this login guards (checked here
 * and again in the database).
 */
export async function signWaiverAction(form: FormData): Promise<void> {
  const runtime = getRuntime();
  if (!runtime.config.parentPortal) {
    notFound();
  }
  const session = await requireSession();
  const camps = await guardedCamps(runtime.pool, session.user.id);
  const selected = camps.find(c => c.orgId === text(form, 'camp'));
  const personId = text(form, 'person');
  const versionId = text(form, 'version');
  if (!selected || !isUuid(personId) || !isUuid(versionId)) {
    notFound();
  }
  if (!(await childDetail(runtime.pool, session.user.id, selected.orgId, personId))) {
    notFound();
  }
  const back = `/parent/children/${personId}?camp=${encodeURIComponent(selected.orgId)}`;
  if (text(form, 'agree') !== 'on') {
    redirect(`${back}&waiver=agree#waivers`);
  }
  try {
    await signCurrentWaiver(runtime.pool, session.user.id, selected.orgId, personId, versionId);
  } catch (error) {
    if (!(error instanceof WaiverChangedError)) {
      throw error;
    }
    redirect(`${back}&waiver=changed#waivers`);
  }
  redirect(`${back}&waiver=signed#waivers`);
}
