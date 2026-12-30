'use client';

import { useCallback, useEffect, useState, type ComponentProps } from 'react';
import type { Person } from '@buxa/contracts';
import { FormPopUp } from '@/components/components';
import { Button } from '@/components/atoms';
import { changeMemberRoleAction } from '@/actions/camp';
import { loadAccessSuggestionAction, loadPersonAction } from '@/actions/people';
import { ROLE_LABEL, idle } from '@buxa/shared';
import { firstNameOf } from '@buxa/shared/names';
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
  canInvite = false,
}: {
  personId: string;
  label?: string;
  /** The button's look. The rows use the neutral glass; the person page's main action is primary. */
  variant?: ComponentProps<typeof Button>['variant'];
  /** A pencil icon with no text, for table rows. Its name is given by accessibleName and shown as a tooltip. */
  iconOnly?: boolean;
  accessibleName?: string;
  initiallyOpen?: boolean;
  canInvite?: boolean;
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
  const { toast, confirm } = useUi();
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
    async (message: string) => {
      toast(message);
      setOpen(false);
      // Roles can call for more access than the person's login has. Only someone who may grant it is offered the change, and nothing
      // changes until they confirm.
      const offer = await loadAccessSuggestionAction(personId).catch(() => null);
      if (!offer) {
        return;
      }
      const to = ROLE_LABEL[offer.to];
      const from = ROLE_LABEL[offer.from];
      const lowering = offer.direction === 'lower';
      const agreed = await confirm(
        lowering
          ? {
              title: `Lower ${firstNameOf(offer.name)}'s access to ${to}?`,
              body: `Their roles no longer call for ${from} access, but they still have it until you change it. Lowering it removes what ${from} can do.`,
              confirmLabel: `Lower access to ${to}`,
            }
          : {
              title: `Set ${firstNameOf(offer.name)}'s access to ${to} as well?`,
              body: `Their roles call for ${to} access, and they have ${from}. Roles alone never change access.`,
              confirmLabel: `Set access to ${to}`,
            },
      );
      if (!agreed) {
        return;
      }
      const form = new FormData();
      form.set('userId', offer.userId);
      form.set('role', offer.to);
      const result = await changeMemberRoleAction(idle, form);
      if (result.status === 'success') {
        toast(lowering ? `Access lowered to ${to}.` : `Access set to ${to}.`);
      } else if (result.status === 'error') {
        toast(result.message, { tone: 'error' });
      }
    },
    [toast, confirm, personId],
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
            <EditPersonForm
              formId={formId}
              person={loaded.person}
              canInvite={canInvite}
              onPendingChange={setPending}
              onSaved={saved}
            />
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
  canInvite,
  onPendingChange,
  onSaved,
}: {
  formId: string;
  person: Person;
  canInvite: boolean;
  onPendingChange: (pending: boolean) => void;
  onSaved: (message: string) => void | Promise<void>;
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
      canInvite={canInvite}
      households={households.choices}
      onPendingChange={onPendingChange}
      onSaved={onSaved}
    />
  );
}
