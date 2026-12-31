'use server';

import { redirect } from 'next/navigation';
import { can } from '@buxa/domain';
import { ROUTES } from '@buxa/shared/config/routes';
import { getRuntime } from '../../shared/runtime';
import { currentActor } from '../common/camp';
import { publishWaiverVersion } from '../../waivers/waivers';

const text = (form: FormData, name: string): string => {
  const value = form.get(name);

  return typeof value === 'string' ? value.trim() : '';
};

/** Publishes the typed text as the next version. An earlier version and its signatures are never changed. */
export async function publishWaiverAction(form: FormData): Promise<void> {
  const actor = await currentActor();
  if (!actor || !can(actor, 'waivers:manage')) {
    redirect(ROUTES.waivers);
  }
  const title = text(form, 'title');
  const body = text(form, 'body');
  if (!title || !body || title.length > 200 || body.length > 20_000) {
    redirect(`${ROUTES.waivers}?error=draft`);
  }
  await publishWaiverVersion(getRuntime().pool, actor, { title, body });
  redirect(`${ROUTES.waivers}?published=1`);
}
