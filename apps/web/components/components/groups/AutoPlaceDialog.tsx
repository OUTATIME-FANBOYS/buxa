'use client';

import { useEffect, useState, useTransition } from 'react';
import type { AutoPlaceResult, AutoPlacementRow, AutoPlacementState } from '@buxa/shared';
import { useUi } from '@buxa/middleware/providers/UiProvider';
import { applyAutoPlacementAction, suggestAutoPlacementAction } from '@/actions/groups';
import { FormPopUp } from '@/components/components';
import { Button } from '@/components/atoms';
import { Pill } from '@/components/elements';

const FORM_ID = 'auto-place-form';

export interface AutoPlaceCamper {
  id: string;
  name: string;
}

/**
 * Auto-place: suggests a group and room for each camper not placed yet, then places the ones staff keep ticked. The suggestions and
 * their checks come from the server; the dialog shows them and sends back only the rows it is told are ready. Each placement is
 * checked again when it is written, so a row that stopped being valid is refused and named, not placed.
 */
export function AutoPlaceDialog({
  sessionId,
  campers,
  onCancel,
  onDone,
}: {
  sessionId: string;
  campers: readonly AutoPlaceCamper[];
  onCancel: () => void;
  onDone: (message: string) => void;
}) {
  const [state, setState] = useState<AutoPlacementState | null>(null);
  const [kept, setKept] = useState<Set<string>>(new Set());
  const [result, setResult] = useState<AutoPlaceResult | null>(null);
  const [pending, startTransition] = useTransition();
  const { toast } = useUi();

  // Keyed on the ids, not the array: a parent re-render with the same campers must not fetch again or reset the ticks.
  const idsKey = campers.map(c => c.id).join(',');

  useEffect(() => {
    let live = true;
    void suggestAutoPlacementAction(sessionId, idsKey ? idsKey.split(',') : []).then(next => {
      if (!live) {
        return;
      }
      setState(next);
      if (next.ok) {
        setKept(new Set(next.rows.filter(r => r.ready).map(r => r.personId)));
      }
    });

    return () => {
      live = false;
    };
  }, [sessionId, idsKey]);

  const rows: AutoPlacementRow[] = state?.ok ? state.rows : [];
  const readyCount = rows.filter(r => r.ready).length;
  const chosen = rows.filter(r => r.ready && kept.has(r.personId));

  function toggle(personId: string) {
    setKept(current => {
      const next = new Set(current);
      if (next.has(personId)) {
        next.delete(personId);
      } else {
        next.add(personId);
      }

      return next;
    });
  }

  function place() {
    startTransition(async () => {
      const outcome = await applyAutoPlacementAction(
        sessionId,
        chosen.map(r => ({ personId: r.personId, groupId: r.groupId ?? '', roomId: r.roomId ?? '' })),
      );
      setResult(outcome);
      if (outcome.placed > 0) {
        toast(outcome.message);
        onDone(outcome.message);
      }
    });
  }

  return (
    <FormPopUp
      title="Auto-place campers"
      intro="Each camper gets the group their age fits with the most space, and a room. Tick the ones to place. Every placement is checked again when it is saved."
      formId={FORM_ID}
      submitLabel={chosen.length === 1 ? 'Place 1 camper' : `Place ${chosen.length} campers`}
      pendingLabel="Placing..."
      submitIcon="user-plus"
      pending={pending}
      submitDisabled={chosen.length === 0 || !state?.ok}
      onCancel={onCancel}
    >
      <form
        id={FORM_ID}
        onSubmit={event => {
          event.preventDefault();
          place();
        }}
        className="stack"
      >
        {state === null && <p className="muted">Checking the suggestions...</p>}
        {state && !state.ok && (
          <p role="alert" className="field-error">
            {state.message}
          </p>
        )}
        {state?.ok && rows.length === 0 && <p className="muted">No campers to place.</p>}
        {state?.ok && rows.length > 0 && (
          <>
            <p className="muted">
              {readyCount} of {rows.length} ready to place.
            </p>
            <div className="table-wrap">
              <table className="table">
                <caption className="sr-only">Suggested placements</caption>
                <thead>
                  <tr>
                    <th scope="col">
                      <span className="sr-only">Place</span>
                    </th>
                    <th scope="col">Camper</th>
                    <th scope="col">Group</th>
                    <th scope="col">Room</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(row => (
                    <tr key={row.personId}>
                      <td>
                        {row.ready ? (
                          <input
                            type="checkbox"
                            aria-label={`Place ${row.name}`}
                            checked={kept.has(row.personId)}
                            onChange={() => toggle(row.personId)}
                          />
                        ) : null}
                      </td>
                      <th scope="row">{row.name}</th>
                      <td>{row.groupName ?? 'None'}</td>
                      <td>{row.roomName ?? 'None'}</td>
                      <td>{row.ready ? <Pill tone="ok">Ready</Pill> : <span className="muted">{row.message}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {result && !result.ok && (
          <p role="alert" className="field-error">
            {result.message}
          </p>
        )}
      </form>
    </FormPopUp>
  );
}

/** The header button on the campers not placed yet card. It opens the auto-place dialog for the campers listed. */
export function AutoPlaceButton({
  sessionId,
  campers,
  onDone,
  label = 'Auto-place',
  variant = 'glass',
}: {
  sessionId: string;
  campers: readonly AutoPlaceCamper[];
  onDone?: (message: string) => void;
  /** The button's text. The placement page shows the count, e.g. "Auto-place 8 campers". */
  label?: string;
  variant?: 'glass' | 'primary';
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        variant={variant}
        size="sm"
        type="button"
        icon="wand"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
      {open && (
        <AutoPlaceDialog
          sessionId={sessionId}
          campers={campers}
          onCancel={() => setOpen(false)}
          onDone={message => {
            setOpen(false);
            onDone?.(message);
          }}
        />
      )}
    </>
  );
}
