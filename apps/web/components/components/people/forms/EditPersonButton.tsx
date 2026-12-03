'use client';

import { useCallback, useEffect, useState, type ComponentProps } from 'react';
import type { Person } from '@buxa/contracts';
import { FormPopUp } from '@/components/components';
import { Button } from '@/components/atoms';
import { loadPersonAction } from '@/actions/people';
import { useUi } from '@buxa/middleware/providers/UiProvider';
import { PersonForm } from './PersonForm';
import { useHouseholdChoices } from './useHouseholdChoices';

/** The pop-up's person: fetched when it opens, since the list row carries only a summary. */
type Loaded = { status: 'idle' } | { status: 'loading' } | { status: 'ready'; person: Person } | { status: 'missing' };

/**
 * The Edit button for a person: on a People row, and on the person's page (labelled Edit details). It opens the Edit person pop-up in
 * place, so the list or the page stays in view, and the person is loaded when it opens. Cancel, Escape or the close button dismiss it
 * without saving. A save toasts and closes; the page's own revalidation refreshes its details. `initiallyOpen` opens it on first
 * render (the person page's /edit address).
 */
export function EditPersonButton({
  personId,
  label = 'Edit',
  variant = 'glass',
  iconOnly = false,
  accessibleName,
  initiallyOpen = false,
}: {
  personId: string;
  label?: string;
  /** The button's look. The rows use the neutral glass; the person page's main action is primary. */
  variant?: ComponentProps<typeof Button>['variant'];
  /** A pencil icon with no text, for table rows. Its name is given by accessibleName and shown as a tooltip. */
  iconOnly?: boolean;
  accessibleName?: string;
  initiallyOpen?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [loaded, setLoaded] = useState<Loaded>({ status: 'idle' });
  // The pop-up portals into the page, so it opens after mount, never during server rendering.
  useEffect(() => {
    if (initiallyOpen) {
      setLoaded({ status: 'loading' });
      setOpen(true);
    }
  }, [initiallyOpen]);
  const { toast } = useUi();
  const formId = `edit-person-form-${personId}`;

  useEffect(() => {
    if (!open) {
      return;
    }
    let current = true;
    loadPersonAction(personId).then(
      person => {
        if (current) {
          setLoaded(person ? { status: 'ready', person } : { status: 'missing' });
        }
      },
      () => {
        if (current) {
          setLoaded({ status: 'missing' });
        }
      },
    );

    return () => {
      current = false;
    };
  }, [open, personId]);

  const close = useCallback(() => setOpen(false), []);
  const saved = useCallback(
    (message: string) => {
      toast(message);
      setOpen(false);
    },
    [toast],
  );
  const openPopUp = () => {
    setLoaded({ status: 'loading' });
    setOpen(true);
  };

  return (
    <>
      {iconOnly ? (
        <Button
          variant={variant}
          type="button"
          iconOnly
          icon="edit"
          aria-label={accessibleName ?? label}
          title={accessibleName ?? label}
          aria-haspopup="dialog"
          onClick={openPopUp}
        />
      ) : (
        <Button variant={variant} type="button" aria-haspopup="dialog" onClick={openPopUp}>
          {label}
        </Button>
      )}
      {open && (
        <FormPopUp
          title="Edit person"
          formId={formId}
          submitLabel="Save changes"
          pendingLabel="Saving…"
          submitIcon="save"
          pending={pending}
          submitDisabled={loaded.status !== 'ready'}
          onCancel={close}
          className="person-dialog"
        >
          {loaded.status === 'ready' && (
            <EditPersonForm formId={formId} person={loaded.person} onPendingChange={setPending} onSaved={saved} />
          )}
          {loaded.status === 'missing' && (
            <p className="muted">This person could not be opened. Refresh the list and try again.</p>
          )}
          {(loaded.status === 'idle' || loaded.status === 'loading') && <p className="muted">Loading…</p>}
        </FormPopUp>
      )}
    </>
  );
}

/** The form for a loaded person. Its household list loads now, while the pop-up is open. */
function EditPersonForm({
  formId,
  person,
  onPendingChange,
  onSaved,
}: {
  formId: string;
  person: Person;
  onPendingChange: (pending: boolean) => void;
  onSaved: (message: string) => void;
}) {
  const households = useHouseholdChoices();
  if (households.status === 'loading') {
    return <p className="muted">Loading…</p>;
  }
  if (households.status === 'failed') {
    return <p className="muted">The households could not be loaded. Close and try again.</p>;
  }

  return (
    <PersonForm
      mode="edit"
      variant="dialog"
      formId={formId}
      person={person}
      households={households.choices}
      onPendingChange={onPendingChange}
      onSaved={onSaved}
    />
  );
}
