'use client';

import { useActionState, useEffect, useState } from 'react';
import { isTimeZone, suggestSlug } from '@buxa/domain';
import { ROUTES } from '@/config/routes';
import { fieldError, idle } from '@buxa/shared';
import { createCampAction } from '@/actions/camp';
import { TextField, Button } from '@/components/elements';
import { HiddenField } from '@/components/atoms';

/** Where the address came from: made from the name until the person types their own. */
interface Draft {
  name: string;
  slug: string;
  slugSource: 'suggested' | 'typed';
}

/** The browser's own zone, or '' when it gives none (or one the camp cannot use). Read only in the browser, never on the server. */
function browserTimeZone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

    return isTimeZone(zone) ? zone : '';
  } catch {
    return '';
  }
}

/**
 * Create a camp. `first` is the first-run screen (no camps yet); otherwise it is an extra camp. The camp takes the browser's time
 * zone, which the form carries as a hidden field. The form cannot be sent until that zone is read; if the browser gives none,
 * the form says so and stays closed. The server refuses a missing or unknown zone too.
 */
export function NewCampForm({ first }: { first: boolean }) {
  const [state, formAction, pending] = useActionState(createCampAction, idle);
  const [draft, setDraft] = useState<Draft>({ name: '', slug: '', slugSource: 'suggested' });
  // null until the browser has been asked (after the page loads); '' when it gave no usable zone.
  const [timezone, setTimezone] = useState<string | null>(null);
  useEffect(() => setTimezone(browserTimeZone()), []);

  const onName = (name: string) =>
    setDraft(d => ({ ...d, name, slug: d.slugSource === 'suggested' ? suggestSlug(name) : d.slug }));
  const onSlug = (slug: string) => setDraft(d => ({ ...d, slug: slug.toLowerCase(), slugSource: 'typed' }));
  const formMessage = state.status === 'error' && !state.fieldErrors ? state.message : undefined;
  const noZone = timezone === '';

  return (
    <div className={first ? 'setup' : 'page narrow'}>
      <div className="panel">
        <div className="page-title">
          <h1>{first ? 'Set up your camp' : 'New camp'}</h1>
          <p className="muted">
            {first ? 'You will be its owner. You can add people after this.' : 'You will be the owner of the new camp.'}
          </p>
        </div>
        <form
          action={formAction}
          className="stack"
          onSubmit={event => {
            // Nothing is sent until the browser's zone is known: the camp must not be created with a zone we did not read.
            if (!timezone) {
              event.preventDefault();
            }
          }}
        >
          <HiddenField name="timezone" value={timezone ?? ''} />
          <TextField
            label="Camp name"
            name="name"
            value={draft.name}
            onChange={onName}
            error={fieldError(state, 'name')}
            maxLength={120}
            autoFocus
          />
          <TextField
            label="Address"
            name="slug"
            value={draft.slug}
            onChange={onSlug}
            error={fieldError(state, 'slug')}
            maxLength={50}
            hint="Used in links to your camp. Lowercase letters, numbers and dashes."
          />
          {timezone && <p className="muted">Camp time zone: {timezone}. You can change it in settings.</p>}
          {noZone && (
            <p className="field-error buxa:text-[length:var(--fs-s)] buxa:text-[var(--crit)]" role="alert">
              This browser did not give a time zone, so the camp cannot be created here. Try another browser.
            </p>
          )}
          {fieldError(state, 'timezone') && (
            <p className="field-error buxa:text-[length:var(--fs-s)] buxa:text-[var(--crit)]" role="alert">
              {fieldError(state, 'timezone')}
            </p>
          )}
          {formMessage && (
            <p className="field-error buxa:text-[length:var(--fs-s)] buxa:text-[var(--crit)]" role="alert">
              {formMessage}
            </p>
          )}
          <div className="row">
            <Button variant="primary" icon="plus" disabled={pending || !timezone}>
              {pending ? 'Creating…' : 'Create camp'}
            </Button>
            {!first && <Button href={ROUTES.camp}>Cancel</Button>}
          </div>
        </form>
      </div>
    </div>
  );
}
