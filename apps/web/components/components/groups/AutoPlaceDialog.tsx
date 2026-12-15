'use client';

import { useEffect, useMemo, useState, useTransition } from 'react';
import type { Group } from '@buxa/contracts';
import type { AutoPlaceResult, AutoPlacementRow, AutoPlacementState } from '@buxa/shared';
import { useUi } from '@buxa/middleware/providers/UiProvider';
import { applyAutoPlacementAction, suggestAutoPlacementAction } from '@/actions/groups';
import { FormPopUp } from '@/components/components';
import { Button } from '@/components/atoms';
import { groupsPath } from '@buxa/shared/config/routes';
import { NothingFits } from './NothingFits';
import { PlanGroupCard } from './PlanGroupCard';
import { ReviewNote } from './ReviewNote';

const FORM_ID = 'auto-place-form';

export interface AutoPlaceCamper {
  id: string;
  name: string;
}

/**
 * Auto-place: suggests a group and room for each camper not placed yet, shows what each group looks like after, and places every
 * camper the server marks ready once staff confirm. Nothing is saved until then. A camper who cannot be placed is named with the reason
 * and left for a manual Place. Each placement is checked again when it is written, so a row that stopped being valid is refused.
 */
export function AutoPlaceDialog({
  sessionId,
  campers,
  groups,
  onCancel,
  onDone,
}: {
  sessionId: string;
  campers: readonly AutoPlaceCamper[];
  /** The session's groups as they are now, so each card can show the count before and after. */
  groups: readonly Group[];
  onCancel: () => void;
  onDone: (message: string) => void;
}) {
  const [state, setState] = useState<AutoPlacementState | null>(null);
  const [result, setResult] = useState<AutoPlaceResult | null>(null);
  const [pending, startTransition] = useTransition();
  const { toast } = useUi();

  // Keyed on the ids, not the array: a parent re-render with the same campers must not fetch again.
  const idsKey = campers.map(c => c.id).join(',');

  useEffect(() => {
    let live = true;
    void suggestAutoPlacementAction(sessionId, idsKey ? idsKey.split(',') : []).then(next => {
      if (live) {
        setState(next);
      }
    });

    return () => {
      live = false;
    };
  }, [sessionId, idsKey]);

  const rows: AutoPlacementRow[] = useMemo(() => (state?.ok ? state.rows : []), [state]);
  const ready = rows.filter(r => r.ready);
  const notReady = rows.filter(r => !r.ready);
  const cards = useMemo(() => planCards(ready, groups), [ready, groups]);

  function place() {
    startTransition(async () => {
      const outcome = await applyAutoPlacementAction(
        sessionId,
        ready.map(r => ({ personId: r.personId, groupId: r.groupId ?? '', roomId: r.roomId ?? '' })),
      );
      setResult(outcome);
      if (outcome.placed > 0) {
        toast(outcome.message);
        onDone(outcome.message);
      }
    });
  }

  const nothingFits = state?.ok === true && ready.length === 0 && notReady.length > 0;

  return (
    <FormPopUp
      title={
        nothingFits
          ? 'Nothing to auto-place yet'
          : `Auto-place ${ready.length} ${ready.length === 1 ? 'camper' : 'campers'}`
      }
      intro={
        nothingFits
          ? 'No camper can be placed with the groups you have. Nothing was changed.'
          : 'Nothing is saved until you confirm. You can move anyone afterwards.'
      }
      formId={FORM_ID}
      submitLabel={`Place ${ready.length} ${ready.length === 1 ? 'camper' : 'campers'}`}
      pendingLabel="Placing..."
      submitIcon="user-plus"
      pending={pending}
      submitDisabled={ready.length === 0 || !state?.ok}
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
        {nothingFits && <NothingFits rows={notReady} groupsHref={groupsPath(sessionId)} />}
        {cards.map(card => (
          <PlanGroupCard
            key={card.groupId}
            name={card.name}
            before={card.before}
            after={card.after}
            capacity={card.capacity}
            names={card.names}
          />
        ))}
        {!nothingFits &&
          notReady.map(row => (
            <ReviewNote key={row.personId} name={row.name}>
              {row.message}
            </ReviewNote>
          ))}
        <p className="muted">
          Matched by age, then the group with the most space. Each camper goes to their group&apos;s room. Capacity, age
          and staff ratio are checked for each camper.
        </p>
        {result && !result.ok && (
          <p role="alert" className="field-error">
            {result.message}
          </p>
        )}
      </form>
    </FormPopUp>
  );
}

/** One card per group the ready campers go to: its count before, after, its capacity, and the names going in. */
function planCards(ready: readonly AutoPlacementRow[], groups: readonly Group[]) {
  const byGroup = new Map<string, AutoPlacementRow[]>();
  for (const row of ready) {
    if (row.groupId) {
      byGroup.set(row.groupId, [...(byGroup.get(row.groupId) ?? []), row]);
    }
  }

  return groups
    .filter(group => byGroup.has(group.id))
    .map(group => {
      const going = byGroup.get(group.id) ?? [];

      return {
        groupId: group.id,
        name: group.name,
        before: group.campers,
        after: group.campers + going.length,
        capacity: group.capacity,
        names: going.map(r => r.name),
      };
    });
}

/** The header button on the campers not placed yet. It opens the auto-place dialog for the campers listed. */
export function AutoPlaceButton({
  sessionId,
  campers,
  groups,
  onDone,
  label = 'Auto-place',
  variant = 'glass',
}: {
  sessionId: string;
  campers: readonly AutoPlaceCamper[];
  groups: readonly Group[];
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
          groups={groups}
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
