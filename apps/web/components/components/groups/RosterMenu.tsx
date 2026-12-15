'use client';

import { useState } from 'react';
import { Icon } from '@/components/atoms';
import { Menu } from '@/components/components/shared';
import { RosterDialog, type RosterChoice } from './RosterDialog';

/**
 * The Roster menu in a session's groups and rooms header. Its one item opens Print or export, which chooses the whole session, one
 * group or one room, and a printable page or a CSV file.
 */
export function RosterMenu({
  sessionId,
  groups,
  rooms,
}: {
  sessionId: string;
  groups: readonly RosterChoice[];
  rooms: readonly RosterChoice[];
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Menu
        label="Roster"
        iconOnly={false}
        triggerVariant="secondary"
        triggerSize="header"
        align="end"
        trigger={
          <>
            <Icon name="print" size={16} />
            Roster
            <Icon name="down" size={14} />
          </>
        }
        items={[{ label: 'Print or export…', icon: 'print', onSelect: () => setOpen(true) }]}
      />
      {open && <RosterDialog sessionId={sessionId} groups={groups} rooms={rooms} onClose={() => setOpen(false)} />}
    </>
  );
}
