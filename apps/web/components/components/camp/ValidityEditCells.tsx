'use client';

import { useState } from 'react';
import type { Member } from '@buxa/contracts';
import { firstNameOf } from '@buxa/shared/names';
import { Button, Icon } from '@/components/atoms';
import { ExpiryControl } from './AccessControls';
import { EditAccessPanel, type PanelOption } from './EditAccessPanel';

/**
 * The Validity and Edit cells of one person's row while Manage access is on. Validity is the expiry menu; Edit is a pencil in a column
 * of its own. The pencil and the menu's "Pick a date…" open the same edit popup, so the fuller choices (role, sensitive data, teacher
 * options, a date) are in one place. Your own row has no menu and no pencil: you cannot change your own access.
 * It returns two cells, so the two share the one popup state.
 */
export function ValidityEditCells({
  member,
  isYou,
  options,
}: {
  member: Member;
  isYou: boolean;
  options: readonly PanelOption[];
}) {
  // 'closed', the popup open as it is, or the popup open on its date field (from "Pick a date…").
  const [panel, setPanel] = useState<'closed' | 'open' | 'date'>('closed');

  return (
    <>
      <td>
        <ExpiryControl member={member} isYou={isYou} picking={panel === 'date'} onPickDate={() => setPanel('date')} />
      </td>
      <td>
        {!isYou && (
          <Button
            type="button"
            iconOnly
            size="sm"
            variant="glass"
            aria-label={`Edit access for ${firstNameOf(member.name)}`}
            onClick={() => setPanel('open')}
          >
            <Icon name="edit" size={14} />
          </Button>
        )}
        {panel !== 'closed' && (
          <EditAccessPanel
            member={member}
            options={options}
            startWithDatePicker={panel === 'date'}
            onClose={() => setPanel('closed')}
          />
        )}
      </td>
    </>
  );
}
