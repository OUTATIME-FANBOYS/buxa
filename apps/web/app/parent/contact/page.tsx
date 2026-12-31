import type { Metadata } from 'next';
import { Button, TextField } from '@/components/atoms';
import { PageHeader } from '@/components/components';
import { getRuntime } from '@buxa/server/shared/runtime';
import { requireSession } from '@buxa/server/shared/session/index';
import { guardedCamps, ownContact } from '@buxa/server/guardian/guardianPortal';
import { updateContactAction } from './actions';

export const metadata: Metadata = { title: 'Contact details' };

const MESSAGES: Record<string, string> = {
  phone: 'Enter a phone number of 3 to 32 characters.',
  email: 'Enter an email address, or leave it empty.',
  unconfirmed: 'That address cannot be used. Use the address you sign in with, or ask the camp to change it.',
};

/**
 * The guardian's own phone and email for one camp. Only the guardian's own details are changed here: no child and no other person is
 * named on the page or in the form.
 */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ camp?: string; saved?: string; error?: string }>;
}) {
  const session = await requireSession();
  const camps = await guardedCamps(getRuntime().pool, session.user.id);
  const { camp, saved, error } = await searchParams;
  const selected = camps.find(c => c.orgId === camp) ?? camps[0] ?? null;
  const contact = selected ? await ownContact(getRuntime().pool, session.user.id, selected.orgId) : null;

  return (
    <div className="parent-page">
      <PageHeader title="Contact details" subtitle={selected ? selected.name : 'Your family at camp'} />

      {selected === null ? (
        <section className="panel" aria-live="polite">
          <h2>No children linked yet</h2>
          <p className="muted">
            Ask the camp for a parent link. Your contact details can be updated once it is linked.
          </p>
        </section>
      ) : (
        <section className="panel" aria-labelledby="contact-form">
          <h2 id="contact-form">Your phone and email</h2>
          {saved === '1' ? (
            <p className="parent-note" role="status">
              Saved.
            </p>
          ) : null}
          {error && MESSAGES[error] ? (
            <p className="parent-note" role="alert">
              {MESSAGES[error]}
            </p>
          ) : null}
          {/* Keyed by camp: the fields keep their own value, and each camp has its own saved details. */}
          <form key={selected.orgId} action={updateContactAction} className="parent-form">
            <input type="hidden" name="camp" value={selected.orgId} />
            <TextField
              label="Phone"
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              defaultValue={contact?.phone ?? ''}
              minLength={3}
              maxLength={32}
              isRequired
            />
            <TextField
              label="Email (optional)"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              defaultValue={contact?.email ?? ''}
              maxLength={254}
            />
            <Button variant="primary" type="submit">
              Save
            </Button>
          </form>
        </section>
      )}
    </div>
  );
}
