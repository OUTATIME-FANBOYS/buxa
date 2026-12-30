'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { DialogActionButton } from '@/components/components';
import { PersonForm } from './PersonForm';
import { useHouseholdChoices } from './useHouseholdChoices';
import { useUi } from '@buxa/middleware/providers/UiProvider';
import { ROUTES } from '@/config/routes';

const FORM_ID = 'new-person-form';

/**
 * The People page's Add person button. It opens the add form in a dialog, so the list stays in view; the dialog closes on Escape,
 * the close button or Cancel, and focus returns to this button. `initialOpen` opens it from the address (?add=person), and
 * `householdId` (from a family's page) joins the new person to that household. The household list loads when the dialog opens.
 */
export function AddPersonButton({
  initialOpen = false,
  householdId,
  reveal = false,
  canInvite = false,
}: {
  initialOpen?: boolean;
  householdId?: string;
  /** Starts as an icon and opens to its label on hover. For the page header; elsewhere the label stays. */
  reveal?: boolean;
  canInvite?: boolean;
}) {
  // A teacher stays in the pop-up after saving, to show the invite link; the form then cannot be saved a second time.
  const [stayed, setStayed] = useState(false);
  const { toast } = useUi();
  const router = useRouter();

  // Opened from the address, closing clears it, so a reload does not open the pop-up again.
  const closed = () => {
    if (initialOpen) {
      router.replace(ROUTES.people);
    }
  };

  return (
    <DialogActionButton
      trigger={{
        variant: 'primary',
        icon: 'user-plus',
        ...(reveal
          ? {
              className: 'button-reveal',
              'aria-label': 'Add person',
              children: <span className="button-reveal__label">Add person</span>,
            }
          : { children: 'Add person' }),
      }}
      shell="form"
      title="Add person"
      formId={FORM_ID}
      submitLabel="Add person"
      pendingLabel="Adding…"
      submitIcon="plus"
      submitDisabled={stayed}
      className="person-dialog"
      initialOpen={initialOpen}
      onClose={closed}
    >
      {api => (
        <NewPersonForm
          householdId={householdId}
          canInvite={canInvite}
          onPendingChange={api.setPending}
          onSaved={(message, stay) => {
            // An added person closes the pop-up and toasts the server's message. A teacher keeps it open for the invite link.
            if (stay) {
              toast(message);
              setStayed(true);
            } else {
              api.succeed(message);
            }
          }}
        />
      )}
    </DialogActionButton>
  );
}

/** The add form. Its household list loads now, while the pop-up is open. */
function NewPersonForm({
  householdId,
  canInvite,
  onPendingChange,
  onSaved,
}: {
  householdId?: string;
  canInvite: boolean;
  onPendingChange: (pending: boolean) => void;
  onSaved: (message: string, stay: boolean) => void;
}) {
  const households = useHouseholdChoices();
  if (households.status === 'loading') {
    return <p className="muted">Loading…</p>;
  }
  if (households.status === 'failed') {
    return <p className="muted">The households could not be loaded. Close and try again.</p>;
  }

  // A family's page joins the person to its household, so the household picker is not needed.
  const joining = householdId === undefined ? undefined : households.choices.find(choice => choice.id === householdId);

  return (
    <PersonForm
      mode="create"
      canInvite={canInvite}
      variant="dialog"
      formId={FORM_ID}
      household={joining ? { id: joining.id, name: joining.name } : null}
      households={joining ? [] : households.choices}
      onPendingChange={onPendingChange}
      onSaved={onSaved}
    />
  );
}
