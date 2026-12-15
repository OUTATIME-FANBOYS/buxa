'use client';

import { useActionState, useCallback, useEffect, useRef, useState } from 'react';
import { idle, type ActionState } from '@buxa/shared';
import { useUi } from '@buxa/middleware/providers/UiProvider';
import { setUpGroupsAction } from '@/actions/groups';
import { FormPopUp } from '@/components/components';
import { Button, HiddenField, TextField } from '@/components/atoms';
import { ActionMessage } from '@/components/components/classes/forms';

const FORM_ID = 'set-up-groups-form';

/** One group row on the set-up form. The id only keys the row in the list; it is not posted. */
interface GroupRow {
  id: number;
}

/**
 * First-time set-up: the groups for a session, entered as rows (name, capacity, optional staff ratio and age range) and created together.
 * Add another group adds a row; Create N groups posts every row. A row with a problem stops the whole set-up and the message names it,
 * so nothing is created from a half-checked list. The rooms are set up on the Groups and rooms page.
 */
export function SetUpGroupsButton({ sessionId, roomNames }: { sessionId: string; roomNames: readonly string[] }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  return (
    <>
      <Button
        variant="primary"
        size="sm"
        type="button"
        icon="users"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        Set up groups
      </Button>
      {open && <SetUpGroupsPopUp sessionId={sessionId} roomNames={roomNames} onCancel={close} onDone={close} />}
    </>
  );
}

function SetUpGroupsPopUp({
  sessionId,
  roomNames,
  onCancel,
  onDone,
}: {
  sessionId: string;
  roomNames: readonly string[];
  onCancel: () => void;
  onDone: () => void;
}) {
  const roomListId = 'set-up-room-names';
  const [state, formAction, pending] = useActionState<ActionState, FormData>(setUpGroupsAction, idle);
  const [rows, setRows] = useState<GroupRow[]>([{ id: 1 }]);
  const nextId = useRef(2);
  const { toast } = useUi();

  useEffect(() => {
    if (state.status === 'success') {
      toast(state.message ?? 'Groups set up.');
      onDone();
    }
  }, [state, toast, onDone]);

  const count = rows.length;
  const label = count === 1 ? 'Create 1 group' : `Create ${count} groups`;

  return (
    <FormPopUp
      title="Set up groups"
      intro="Name each group, its capacity, and the ages it takes. You can add a staff ratio too. Groups can be edited afterwards."
      formId={FORM_ID}
      submitLabel={label}
      pendingLabel="Creating..."
      submitIcon="plus"
      pending={pending}
      onCancel={onCancel}
    >
      <form id={FORM_ID} action={formAction} className="stack">
        <HiddenField name="sessionId" value={sessionId} />
        <datalist id={roomListId}>
          {roomNames.map(name => (
            <option key={name} value={name} />
          ))}
        </datalist>
        {rows.map((row, index) => (
          <fieldset key={row.id} className="set-up-row">
            <legend className="set-up-row__title">Group {index + 1}</legend>
            <TextField label="Name" name="name" isRequired maxLength={120} autoComplete="off" />
            <TextField label="Capacity (campers)" name="capacity" isRequired inputMode="numeric" />
            <TextField
              label="Staff ratio (campers per staff)"
              name="ratioCampers"
              inputMode="numeric"
              hint="Optional."
            />
            <TextField label="Youngest age" name="ageMin" inputMode="numeric" hint="Optional." />
            <TextField label="Oldest age" name="ageMax" inputMode="numeric" />
            <TextField
              label="Room"
              name="room"
              inputProps={{ list: roomListId }}
              autoComplete="off"
              maxLength={120}
              hint="Optional. A room the session has is used; a new name creates the room."
            />
            {rows.length > 1 && (
              <Button
                variant="ghost"
                size="sm"
                type="button"
                onClick={() => setRows(current => current.filter(r => r.id !== row.id))}
              >
                Remove group {index + 1}
              </Button>
            )}
          </fieldset>
        ))}
        <div>
          <Button
            variant="secondary"
            size="sm"
            type="button"
            icon="plus"
            onClick={() => {
              const id = nextId.current;
              nextId.current += 1;
              setRows(current => [...current, { id }]);
            }}
          >
            Add another group
          </Button>
        </div>
        <ActionMessage state={state} />
      </form>
    </FormPopUp>
  );
}
