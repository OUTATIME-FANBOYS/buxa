'use client';

import { useState } from 'react';
import { Dialog } from '@/components/components';
import { Select, TextField, Button } from '@/components/atoms';
import { useStore } from '@buxa/middleware/providers/providers';
import type { Column, ColumnKind } from '@buxa/shared';

export function ColumnDialog({ boardId, column, onClose }: { boardId: string; column?: Column; onClose: () => void }) {
  const { actions } = useStore();
  const [name, setName] = useState(column?.name ?? '');
  const [kind, setKind] = useState<ColumnKind>(column?.kind ?? 'active');
  const [err, setErr] = useState<string | null>(null);

  // Saves on the server. A refused or stale save keeps the dialog open with the name and kind as typed; the notice says why.
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      return setErr('Name the column.');
    }
    if (name.length > 60) {
      return setErr('Keep the name to 60 characters or fewer.');
    }
    const saved = column
      ? await actions.updateColumn(boardId, column, { name: name.trim(), kind })
      : await actions.createColumn(boardId, { name: name.trim(), kind });
    if (saved.kind === 'saved') {
      onClose();
    }
  };

  return (
    <Dialog title={column ? 'Edit column' : 'New column'} onClose={onClose}>
      <form className="stack" noValidate onSubmit={e => void submit(e)}>
        <TextField
          label="Name"
          error={err}
          value={name}
          onChange={value => {
            setName(value);
            setErr(null);
          }}
          autoFocus
          placeholder="e.g. Blocked"
        />
        <Select
          label="Counts as"
          hint="Used by the dashboard and reports to measure progress."
          value={kind}
          onChange={value => {
            if (value) {
              setKind(value as ColumnKind);
            }
          }}
          options={[
            { value: 'open', label: 'Not started' },
            { value: 'active', label: 'In progress' },
            { value: 'done', label: 'Done' },
          ]}
        />
        <div className="row-end">
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" icon={column ? 'save' : 'plus'}>
            {column ? 'Save' : 'Add column'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
