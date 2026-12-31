'use server';
import { notFound, redirect } from 'next/navigation';
import { ROUTES } from '@/config/routes';
import { getRuntime } from '@buxa/server/shared/runtime';
import { requireSession } from '@buxa/server/shared/session/index';
import { guardedCamps, updateOwnContact } from '@buxa/server/guardian/guardianPortal';

const EMAIL = /^[^\s@]+@[^\s@]+$/;

/** A text field from the form. A file or a missing field is an empty string. */
const text = (form: FormData, name: string): string => {
  const value = form.get(name);

  return typeof value === 'string' ? value : '';
};

/**
 * Saves the signed-in guardian's own phone and email for one camp. The camp must be one this login guards (checked here and again in the
 * database). The form carries no person id: the database finds the guardian's own person from the login.
 */
export async function updateContactAction(form: FormData): Promise<void> {
  const runtime = getRuntime();
  if (!runtime.config.parentPortal) {
    notFound();
  }
  const session = await requireSession();
  const camps = await guardedCamps(runtime.pool, session.user.id);
  const selected = camps.find(c => c.orgId === text(form, 'camp'));
  if (!selected) {
    notFound();
  }

  const phone = text(form, 'phone').trim();
  const email = text(form, 'email').trim();
  const back = `${ROUTES.parentContact}?camp=${encodeURIComponent(selected.orgId)}`;
  if (phone.length < 3 || phone.length > 32) {
    redirect(`${back}&error=phone`);
  }
  if (email.length > 254 || (email !== '' && !EMAIL.test(email))) {
    redirect(`${back}&error=email`);
  }

  const saved = await updateOwnContact(runtime.pool, session.user.id, selected.orgId, {
    phone,
    email: email === '' ? null : email,
  });
  redirect(saved ? `${back}&saved=1` : `${back}&error=unconfirmed`);
}
