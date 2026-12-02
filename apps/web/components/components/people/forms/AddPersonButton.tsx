'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { DialogActionButton } from '@/components/components';
import type { HouseholdChoice } from '@buxa/shared';
import { PersonForm } from './PersonForm';
import { useUi } from '@buxa/middleware/providers/UiProvider';
import { ROUTES } from '@/config/routes';

const FORM_ID = 'new-person-form';

/**
 * The People page's Add person button. It opens the add form in a dialog, so the list stays in view; the dialog closes on Escape,
 * the close button or Cancel, and focus returns to this button. `initialOpen` opens it from the address (?add=person), and
 * `householdId` (from a family's page) joins the new person to that household.
 */
export function AddPersonButton({
  households,
  initialOpen = false,
  householdId,
}: {
  households: readonly HouseholdChoice[];
  initialOpen?: boolean;
  householdId?: string;
}) {
  // A teacher stays in the pop-up after saving, to show the invite link; the form then cannot be saved a second time.
  const [stayed, setStayed] = useState(false);
  const { toast } = useUi();
  const router = useRouter();
  // A family's page joins the person to its household, so the household picker is not needed.
  const joining = householdId === undefined ? undefined : households.find(choice => choice.id === householdId);

  // Opened from the address, closing clears it, so a reload does not open the pop-up again.
  const closed = () => {
    if (initialOpen) {
      router.replace(ROUTES.people);
    }
  };

  return (
    <DialogActionButton
      trigger={{ variant: 'primary', icon: 'user-plus', children: 'Add person' }}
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
        <PersonForm
          mode="create"
          variant="dialog"
          formId={FORM_ID}
          household={joining ? { id: joining.id, name: joining.name } : null}
          households={joining ? [] : households}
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
