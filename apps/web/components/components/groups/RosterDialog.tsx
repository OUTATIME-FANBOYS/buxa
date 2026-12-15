'use client';

import { useState, type FormEvent } from 'react';
import { rosterScopeQuery, type RosterScope } from '@buxa/domain';
import { FormPopUp } from '@/components/components';
import { RadioGroup, Select } from '@/components/atoms';
import { rosterCsvPath, rosterPrintPath } from '@/config/routes';

export interface RosterChoice {
  id: string;
  name: string;
}

type ScopeKind = RosterScope['kind'];
type Format = 'print' | 'csv';

const FORM_ID = 'roster-form';

/**
 * Print or export the roster: the whole session, one group, or one room, as a printable page or a CSV file. The choice becomes a link
 * (the same routes the Roster menu used), so the server applies the access rules and the scope in one place.
 */
export function RosterDialog({
  sessionId,
  groups,
  rooms,
  onClose,
}: {
  sessionId: string;
  groups: readonly RosterChoice[];
  rooms: readonly RosterChoice[];
  onClose: () => void;
}) {
  const [kind, setKind] = useState<ScopeKind>('session');
  const [groupId, setGroupId] = useState(groups[0]?.id ?? '');
  const [roomId, setRoomId] = useState(rooms[0]?.id ?? '');
  const [format, setFormat] = useState<Format>('print');

  const scope: RosterScope =
    kind === 'group' && groupId
      ? { kind: 'group', groupId }
      : kind === 'room' && roomId
        ? { kind: 'room', roomId }
        : { kind: 'session' };
  const query = rosterScopeQuery(scope);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (format === 'csv') {
      window.location.assign(rosterCsvPath(sessionId, query));
    } else {
      window.open(rosterPrintPath(sessionId, query), '_blank', 'noopener');
    }
    onClose();
  }

  return (
    <FormPopUp
      title="Print or export roster"
      intro="Choose who is in the roster, then how you want it."
      formId={FORM_ID}
      submitLabel={format === 'csv' ? 'Export CSV' : 'Print roster'}
      pendingLabel="Working..."
      submitIcon={format === 'csv' ? 'download' : 'print'}
      pending={false}
      onCancel={onClose}
    >
      <form id={FORM_ID} onSubmit={submit} className="stack">
        <RadioGroup
          label="Who"
          name="scope"
          value={kind}
          onChange={value => setKind(value as ScopeKind)}
          options={[
            { value: 'session', label: 'Whole session' },
            { value: 'group', label: 'One group', isDisabled: groups.length === 0 },
            { value: 'room', label: 'One room', isDisabled: rooms.length === 0 },
          ]}
        />
        {kind === 'group' && (
          <Select
            label="Group"
            name="group"
            value={groupId}
            onChange={value => setGroupId(value ?? '')}
            options={groups.map(group => ({ value: group.id, label: group.name }))}
          />
        )}
        {kind === 'room' && (
          <Select
            label="Room"
            name="room"
            value={roomId}
            onChange={value => setRoomId(value ?? '')}
            options={rooms.map(room => ({ value: room.id, label: room.name }))}
          />
        )}
        <RadioGroup
          label="Format"
          name="format"
          value={format}
          onChange={value => setFormat(value as Format)}
          options={[
            { value: 'print', label: 'Printable page', description: 'Opens in a new tab to print or save as PDF.' },
            { value: 'csv', label: 'CSV file', description: 'A spreadsheet with one row per person.' },
          ]}
        />
      </form>
    </FormPopUp>
  );
}
